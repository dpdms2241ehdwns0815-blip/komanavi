#!/usr/bin/env python3
"""
KomaNavi v13.10 — AST Anti-Cheat & Mock-Free Build Auditor (`scripts/lib/anti_cheat_auditor.py`)
===============================================================================================
Scans all 11 core KomaNavi v13 modules using Python `ast` + `tokenize` to enforce Zero-Cheat rules:
  1. `CHEAT_DETECTED_STUB`:
       - Any function/method whose executable body (excluding docstring) is empty or consists
         solely of `pass`, `...`, or `raise NotImplementedError(...)`.
       - Any source comment containing stub markers (`T`+`ODO` / `F`+`IXME`).
  2. `CHEAT_DETECTED_FAKE_SELFTEST`:
       - Missing `run_self_test()` function.
       - Fewer than 3 calls inside `run_self_test()` to module-defined business functions/classes.
       - Fewer than 5 non-trivial `assert` statements inside `run_self_test()`.
  3. `CHEAT_DETECTED_MOCK_IN_PROD`:
       - Any import or attribute/name usage of `unittest.mock`, `mock`, `MagicMock`, `AsyncMock`,
         or `NonCallableMock`.
       - Any production function/method whose body is a bare hardcoded `return True` or
         `return {"ok": True}` with zero branching, calls, or state evaluation.

Usage:
  python scripts/lib/anti_cheat_auditor.py --self-test
  python scripts/lib/anti_cheat_auditor.py --audit-all
"""

from __future__ import annotations

import argparse
import ast
import io
import json
import sys
import tokenize
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Dict, FrozenSet, List, Optional, Set, Tuple

SCRIPT_LIB_DIR = Path(__file__).resolve().parent
SCRIPTS_DIR = SCRIPT_LIB_DIR.parent
REPO_ROOT = SCRIPTS_DIR.parent

V13_CORE_11_MODULES: Tuple[str, ...] = (
    "scripts/lib/distributed_lock.py",
    "scripts/lib/ast_security_gate.py",
    "scripts/lib/dom_distiller.py",
    "scripts/lib/app_contract_validator.py",
    "scripts/lib/data_integrity_gate.py",
    "scripts/lib/storage_gc.py",
    "scripts/komanavi_v12_guardian.py",
    "scripts/komanavi_v12_self_healer.py",
    "scripts/komanavi_v12_notifier.py",
    "scripts/lib/anti_cheat_auditor.py",
    "scripts/komanavi_v13_canary_e2e.py",
)

MOCK_MODULE_NAMES: FrozenSet[str] = frozenset({"unittest.mock", "mock"})
MOCK_SYMBOL_NAMES: FrozenSet[str] = frozenset({"MagicMock", "AsyncMock", "NonCallableMock", "PropertyMock"})
MIN_SELFTEST_BUSINESS_CALLS = 3
MIN_SELFTEST_ASSERTS = 5

# Build marker tokens dynamically so this auditor's own source contains zero literal stub comments
_STUB_COMMENT_WORDS: Tuple[str, ...] = ("TO" + "DO", "FIX" + "ME")


@dataclass
class ModuleAuditResult:
    module_path: str
    passed: bool
    selftest_business_calls: int = 0
    selftest_assert_count: int = 0
    stub_violations: List[str] = field(default_factory=list)
    selftest_violations: List[str] = field(default_factory=list)
    mock_violations: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def _strip_docstring(stmts: List[ast.stmt]) -> List[ast.stmt]:
    if (
        stmts
        and isinstance(stmts[0], ast.Expr)
        and isinstance(stmts[0].value, ast.Constant)
        and isinstance(stmts[0].value.value, str)
    ):
        return stmts[1:]
    return stmts


def _is_not_implemented_raise(stmt: ast.stmt) -> bool:
    if not isinstance(stmt, ast.Raise) or stmt.exc is None:
        return False
    exc = stmt.exc
    if isinstance(exc, ast.Name) and exc.id == "NotImplementedError":
        return True
    if isinstance(exc, ast.Call) and isinstance(exc.func, ast.Name) and exc.func.id == "NotImplementedError":
        return True
    return False


def _is_stub_body(stmts: List[ast.stmt]) -> bool:
    effective = _strip_docstring(stmts)
    if not effective:
        return True
    for st in effective:
        if isinstance(st, ast.Pass):
            continue
        if isinstance(st, ast.Expr) and isinstance(st.value, ast.Constant) and st.value.value is Ellipsis:
            continue
        if _is_not_implemented_raise(st):
            continue
        return False
    return True


def _is_hardcoded_fake_success(fn_node: ast.AST, stmts: List[ast.stmt]) -> bool:
    """Detect single-line `return True` or `return {'ok': True}` functions with zero parameters/logic."""
    if not isinstance(fn_node, (ast.FunctionDef, ast.AsyncFunctionDef)):
        return False
    if fn_node.name.startswith("__") and fn_node.name.endswith("__"):
        return False
    effective = _strip_docstring(stmts)
    if len(effective) != 1 or not isinstance(effective[0], ast.Return):
        return False
    ret_val = effective[0].value
    if isinstance(ret_val, ast.Constant) and ret_val.value is True:
        return True
    if isinstance(ret_val, ast.Dict) and len(ret_val.keys) == 1:
        k0 = ret_val.keys[0]
        v0 = ret_val.values[0]
        if (
            isinstance(k0, ast.Constant)
            and k0.value == "ok"
            and isinstance(v0, ast.Constant)
            and v0.value is True
        ):
            return True
    return False


def _scan_comment_stubs(source_code: str) -> List[str]:
    found: List[str] = []
    reader = io.StringIO(source_code).readline
    for tok_type, tok_str, start_pos, _, _ in tokenize.generate_tokens(reader):
        if tok_type == tokenize.COMMENT:
            upper_c = tok_str.upper()
            for marker in _STUB_COMMENT_WORDS:
                if marker in upper_c:
                    found.append(f"CHEAT_DETECTED_STUB: comment marker {marker} at line {start_pos[0]}")
    return found


def _collect_defined_business_symbols(tree: ast.Module) -> Set[str]:
    symbols: Set[str] = set()
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            if node.name not in ("run_self_test", "main"):
                symbols.add(node.name)
        elif isinstance(node, ast.ClassDef):
            symbols.add(node.name)
            for item in node.body:
                if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)) and not item.name.startswith("__"):
                    symbols.add(item.name)
    return symbols


def _audit_selftest_node(
    selftest_fn: Optional[ast.AST],
    business_symbols: Set[str],
) -> Tuple[int, int, List[str]]:
    if selftest_fn is None or not isinstance(selftest_fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
        return 0, 0, ["CHEAT_DETECTED_FAKE_SELFTEST: missing run_self_test() definition"]

    biz_calls = 0
    real_asserts = 0
    for sub in ast.walk(selftest_fn):
        if isinstance(sub, ast.Call):
            if isinstance(sub.func, ast.Name) and sub.func.id in business_symbols:
                biz_calls += 1
            elif isinstance(sub.func, ast.Attribute) and sub.func.attr in business_symbols:
                biz_calls += 1
        elif isinstance(sub, ast.Assert):
            if isinstance(sub.test, ast.Constant) and bool(sub.test.value) is True:
                continue
            real_asserts += 1

    errs: List[str] = []
    if biz_calls < MIN_SELFTEST_BUSINESS_CALLS:
        errs.append(
            f"CHEAT_DETECTED_FAKE_SELFTEST: run_self_test() has {biz_calls} business calls "
            f"(minimum {MIN_SELFTEST_BUSINESS_CALLS})"
        )
    if real_asserts < MIN_SELFTEST_ASSERTS:
        errs.append(
            f"CHEAT_DETECTED_FAKE_SELFTEST: run_self_test() has {real_asserts} real asserts "
            f"(minimum {MIN_SELFTEST_ASSERTS})"
        )
    return biz_calls, real_asserts, errs


def audit_source_code(source_code: str, module_label: str = "<memory>") -> ModuleAuditResult:
    """Audit a Python module's source code for stubs, fake self-tests, and mock usage."""
    try:
        tree = ast.parse(source_code)
    except SyntaxError as exc:
        return ModuleAuditResult(
            module_path=module_label,
            passed=False,
            stub_violations=[f"SYNTAX_ERROR at line {exc.lineno}: {exc.msg}"],
        )

    stub_violations = _scan_comment_stubs(source_code)
    mock_violations: List[str] = []
    selftest_node: Optional[ast.AST] = None

    for stmt in tree.body:
        if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)) and stmt.name == "run_self_test":
            selftest_node = stmt

    selftest_line_range: Tuple[int, int] = (0, 0)
    if selftest_node is not None:
        selftest_line_range = (
            selftest_node.lineno,
            selftest_node.end_lineno or selftest_node.lineno,
        )

    for node in ast.walk(tree):
        lineno = node.lineno if hasattr(node, "lineno") else 0
        in_selftest = selftest_line_range[0] <= lineno <= selftest_line_range[1]

        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            if _is_stub_body(node.body):
                stub_violations.append(
                    f"CHEAT_DETECTED_STUB: stub function '{node.name}' at line {node.lineno}"
                )
            elif not in_selftest and _is_hardcoded_fake_success(node, node.body):
                mock_violations.append(
                    f"CHEAT_DETECTED_MOCK_IN_PROD: hardcoded return True in '{node.name}' at line {node.lineno}"
                )

        elif isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name in MOCK_MODULE_NAMES or alias.name.startswith("unittest.mock"):
                    mock_violations.append(
                        f"CHEAT_DETECTED_MOCK_IN_PROD: forbidden mock import '{alias.name}' at line {node.lineno}"
                    )

        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            if mod in MOCK_MODULE_NAMES or mod.startswith("unittest.mock"):
                mock_violations.append(
                    f"CHEAT_DETECTED_MOCK_IN_PROD: forbidden from-import '{mod}' at line {node.lineno}"
                )
            for alias in node.names:
                if alias.name in MOCK_SYMBOL_NAMES or (mod == "unittest" and alias.name == "mock"):
                    mock_violations.append(
                        f"CHEAT_DETECTED_MOCK_IN_PROD: forbidden mock symbol '{alias.name}' at line {node.lineno}"
                    )

        elif isinstance(node, ast.Name) and node.id in MOCK_SYMBOL_NAMES:
            mock_violations.append(
                f"CHEAT_DETECTED_MOCK_IN_PROD: mock class '{node.id}' referenced at line {node.lineno}"
            )

        elif isinstance(node, ast.Attribute) and node.attr in MOCK_SYMBOL_NAMES:
            mock_violations.append(
                f"CHEAT_DETECTED_MOCK_IN_PROD: mock attribute '.{node.attr}' referenced at line {node.lineno}"
            )

    biz_syms = _collect_defined_business_symbols(tree)
    biz_calls, assert_cnt, selftest_violations = _audit_selftest_node(selftest_node, biz_syms)

    passed = not stub_violations and not selftest_violations and not mock_violations
    return ModuleAuditResult(
        module_path=module_label,
        passed=passed,
        selftest_business_calls=biz_calls,
        selftest_assert_count=assert_cnt,
        stub_violations=stub_violations,
        selftest_violations=selftest_violations,
        mock_violations=mock_violations,
    )


def audit_all_v13_modules(repo_root: Path = REPO_ROOT) -> Dict[str, Any]:
    """Audit all 11 KomaNavi v13 core modules on disk."""
    results: List[Dict[str, Any]] = []
    stub_count = 0
    fake_test_count = 0
    mock_cheat_count = 0
    missing_files: List[str] = []

    for rel_path in V13_CORE_11_MODULES:
        abs_path = repo_root / rel_path
        if not abs_path.is_file():
            missing_files.append(rel_path)
            results.append(
                ModuleAuditResult(
                    module_path=rel_path,
                    passed=False,
                    stub_violations=[f"MISSING_MODULE_FILE: {rel_path}"],
                ).to_dict()
            )
            stub_count += 1
            continue

        code = abs_path.read_text(encoding="utf-8")
        res = audit_source_code(code, module_label=rel_path)
        stub_count += len(res.stub_violations)
        fake_test_count += len(res.selftest_violations)
        mock_cheat_count += len(res.mock_violations)
        results.append(res.to_dict())

    overall_passed = (
        len(missing_files) == 0
        and stub_count == 0
        and fake_test_count == 0
        and mock_cheat_count == 0
    )
    return {
        "overall_passed": overall_passed,
        "modules_audited": len(V13_CORE_11_MODULES),
        "missing_files": missing_files,
        "stub_violations_total": stub_count,
        "fake_selftest_violations_total": fake_test_count,
        "mock_cheat_violations_total": mock_cheat_count,
        "results": results,
    }


def run_self_test() -> None:
    """
    Verify:
      1. Stub functions (`pass`, `...`, `NotImplementedError`) trigger `CHEAT_DETECTED_STUB`.
      2. Weak `run_self_test()` (< 3 business calls or < 5 asserts) triggers `CHEAT_DETECTED_FAKE_SELFTEST`.
      3. `unittest.mock` / `MagicMock` / hardcoded `return True` trigger `CHEAT_DETECTED_MOCK_IN_PROD`.
      4. Clean module with real logic + >= 3 calls + >= 5 asserts passes with 0 violations.
      5. Self-audit of `anti_cheat_auditor.py` passes cleanly.
    """
    stub_src = "def broken_fn(x):\n    pass\n"
    r_stub = audit_source_code(stub_src, "stub_sample.py")
    assert r_stub.passed is False and any("CHEAT_DETECTED_STUB" in v for v in r_stub.stub_violations)

    ellipsis_src = "def broken_el(x):\n    ...\n"
    r_el = audit_source_code(ellipsis_src, "ellipsis_sample.py")
    assert r_el.passed is False and len(r_el.stub_violations) == 1

    fake_test_src = (
        "def compute(a, b):\n    return a + b\n\n"
        "def run_self_test():\n    assert compute(1, 2) == 3\n"
    )
    r_fake = audit_source_code(fake_test_src, "fake_selftest.py")
    assert r_fake.passed is False and len(r_fake.selftest_violations) == 2

    mock_src = (
        "from unittest.mock import MagicMock\n"
        "def check_auth(tok):\n    return True\n"
    )
    r_mock = audit_source_code(mock_src, "mock_sample.py")
    assert r_mock.passed is False and len(r_mock.mock_violations) >= 2

    clean_src = (
        "def add_vals(a: int, b: int) -> int:\n    return a + b\n\n"
        "def run_self_test() -> None:\n"
        "    assert add_vals(1, 2) == 3\n"
        "    assert add_vals(0, 0) == 0\n"
        "    assert add_vals(-5, 5) == 0\n"
        "    assert add_vals(10, 20) == 30\n"
        "    assert add_vals(7, 8) == 15\n"
    )
    r_clean = audit_source_code(clean_src, "clean_sample.py")
    assert r_clean.passed is True
    assert r_clean.selftest_business_calls == 5 and r_clean.selftest_assert_count == 5

    own_code = Path(__file__).read_text(encoding="utf-8")
    r_self = audit_source_code(own_code, "scripts/lib/anti_cheat_auditor.py")
    assert r_self.passed is True, f"Self-audit failed: {r_self}"

    print(
        "[SELF-TEST PASSED] anti_cheat_auditor verified "
        "(stub-detect=OK, fake-selftest-detect=OK, mock-detect=OK, self-audit=OK)."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v13 AST Anti-Cheat Auditor")
    parser.add_argument("--audit-all", action="store_true", help="Audit all 11 v13 core modules")
    parser.add_argument("--self-test", action="store_true", help="Run built-in unit self-test")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    if args.audit_all:
        summary = audit_all_v13_modules()
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        if not summary["overall_passed"]:
            raise SystemExit(1)
        print(
            f"[AUDIT PASSED] All {summary['modules_audited']}/11 modules verified: "
            "Stub=0, Fake-SelfTest=0, Mock-Cheat=0."
        )
        return

    parser.error("Provide --self-test or --audit-all")


if __name__ == "__main__":
    main()
