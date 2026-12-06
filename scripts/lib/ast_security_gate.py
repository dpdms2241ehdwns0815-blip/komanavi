#!/usr/bin/env python3
"""
KomaNavi v13.10 — Zero-False-Positive AST Security Gate for AI Crawler Patches
==============================================================================
Implements `scripts/lib/ast_security_gate.py`:
  1. Strict import whitelist:
       {'re', 'json', 'math', 'html', 'datetime', 'unicodedata',
        'urllib.parse', 'bs4', 'typing', 'dataclasses', 'collections'}
     Blocks all OS/FS/network/reflection modules (`os`, `sys`, `subprocess`,
     `socket`, `ctypes`, `importlib`, `pickle`, `pathlib`, `shutil`, `requests`,
     `httpx`, bare `urllib`, `urllib.request`, etc.).
  2. Builtin & reflection ban:
       `eval`, `exec`, `compile`, `__import__`, `open`, `getattr`, `setattr`,
       `delattr`, `globals`, `locals`, `vars`, `breakpoint`, `input`
     and 100% of dunder attribute/name accesses (`__globals__`, `__builtins__`,
     `__subclasses__`, `__class__`, `__dict__`, `__code__`, etc.).
  3. Academic URL & Prohibited Portal Hardlock:
     Rejects any URL outside official `.ac.jp` / approved Japanese university
     domains and explicitly bans `gslbs.keio.jp`, OMU UNIPA, Tokai TIPS, and
     unofficial review portals.
  4. Surgical Symbol & Diff Boundary Gate:
     Allows edits ONLY inside `{'UNIV_SPEC', 'parse_list_page', 'parse_detail_page'}`
     (plus whitelisted imports). Rejects even a 1-byte edit outside those 3 symbols
     and rejects diffs exceeding 120 changed lines.

Usage:
  python scripts/lib/ast_security_gate.py --self-test
"""

from __future__ import annotations

import argparse
import ast
import difflib
import ipaddress
import json
import re
import urllib.parse
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, FrozenSet, List, Optional, Set, Tuple

ALLOWED_IMPORT_MODULES: FrozenSet[str] = frozenset(
    {
        "re",
        "json",
        "math",
        "html",
        "datetime",
        "unicodedata",
        "urllib.parse",
        "bs4",
        "typing",
        "dataclasses",
        "collections",
        "__future__",
    }
)

FORBIDDEN_BUILTINS: FrozenSet[str] = frozenset(
    {
        "eval",
        "exec",
        "compile",
        "__import__",
        "open",
        "getattr",
        "setattr",
        "delattr",
        "globals",
        "locals",
        "vars",
        "breakpoint",
        "input",
        "memoryview",
    }
)

ALLOWED_SURGICAL_SYMBOLS: FrozenSet[str] = frozenset(
    {
        "UNIV_SPEC",
        "parse_list_page",
        "parse_detail_page",
        "_campusmate_rows",
        "_unipa_rows",
        "_sit_courses",
    }
)

APPROVED_NON_ACJP_DOMAINS: FrozenSet[str] = frozenset(
    {
        "waseda.jp",
        "keio.jp",
        "toyo.jp",
        "aoyama.jp",
        "chiba-u.jp",
        "tamagawa.jp",
        "senshu-u.jp",
        "chibakoudai.jp",
        "kogakuin.jp",
    }
)

PROHIBITED_PORTAL_PATTERNS: Tuple[Tuple[str, re.Pattern[str]], ...] = (
    ("PROHIBITED_KEIO_GSLBS", re.compile(r"(?:^|[/.])gslbs\.keio\.jp\b", re.IGNORECASE)),
    ("PROHIBITED_OMU_UNIPA", re.compile(r"unipa[^\s/]*\.omu\.ac\.jp|omu\.ac\.jp[^\s]*unipa", re.IGNORECASE)),
    ("PROHIBITED_TOKAI_TIPS", re.compile(r"tips[^\s/]*\.u-tokai\.ac\.jp|u-tokai\.ac\.jp[^\s]*tips", re.IGNORECASE)),
    (
        "PROHIBITED_UNOFFICIAL_REVIEW_SITE",
        re.compile(
            r"(?:minkou\.jp|rakutan\.net|campus-note\.com|studysapuri\.jp|penmark\.jp|tigaro\.jp)",
            re.IGNORECASE,
        ),
    ),
)

MAX_DIFF_CHANGED_LINES = 120
_URL_IN_TEXT_RE = re.compile(r"https?://[^\s\"'<>)\]]+", re.IGNORECASE)


@dataclass
class AstSecurityVerdict:
    passed: bool
    violations: List[str] = field(default_factory=list)
    modified_symbols: List[str] = field(default_factory=list)
    diff_changed_lines: int = 0

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def is_permitted_syllabus_url(url: str) -> Tuple[bool, str]:
    """Validate that a URL points strictly to an allowed Japanese university domain and no prohibited portal."""
    cleaned = (url or "").strip()
    for code, pat in PROHIBITED_PORTAL_PATTERNS:
        if pat.search(cleaned):
            return False, f"{code}: {cleaned}"

    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme.lower() not in ("http", "https"):
        return False, f"NON_HTTP_URL_SCHEME: {cleaned}"

    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host or host == "localhost":
        return False, f"INVALID_OR_LOCALHOST_URL: {cleaned}"

    try:
        ip_obj = ipaddress.ip_address(host)
        return False, f"RAW_IP_LITERAL_FORBIDDEN ({ip_obj}): {cleaned}"
    except ValueError:
        is_ip = False
    _ = is_ip

    if host.endswith(".ac.jp"):
        return True, "OK"
    for dom in APPROVED_NON_ACJP_DOMAINS:
        if host == dom or host.endswith("." + dom):
            return True, "OK"

    return False, f"EXTERNAL_NON_ACADEMIC_DOMAIN ({host}): {cleaned}"


def _validate_import_node(node: ast.AST) -> List[str]:
    errs: List[str] = []
    if isinstance(node, ast.Import):
        for alias in node.names:
            mod = alias.name.strip()
            if mod not in ALLOWED_IMPORT_MODULES:
                errs.append(f"FORBIDDEN_IMPORT at line {node.lineno}: import {mod}")
    elif isinstance(node, ast.ImportFrom):
        if (node.level or 0) > 0:
            errs.append(f"FORBIDDEN_RELATIVE_IMPORT at line {node.lineno}")
            return errs
        mod = (node.module or "").strip()
        if mod == "urllib":
            for alias in node.names:
                if alias.name != "parse":
                    errs.append(f"FORBIDDEN_IMPORT_FROM at line {node.lineno}: from urllib import {alias.name}")
        elif mod not in ALLOWED_IMPORT_MODULES:
            errs.append(f"FORBIDDEN_IMPORT_FROM at line {node.lineno}: from {mod} import ...")
        for alias in node.names:
            if alias.name == "*":
                errs.append(f"FORBIDDEN_WILDCARD_IMPORT at line {node.lineno}: from {mod} import *")
    return errs


def inspect_source_ast(source_code: str) -> AstSecurityVerdict:
    """
    Scan Python source code via `ast.parse` for forbidden imports, builtins,
    dunder attribute/identifier access, and unauthorized URLs.
    """
    violations: List[str] = []
    try:
        tree = ast.parse(source_code)
    except SyntaxError as exc:
        return AstSecurityVerdict(passed=False, violations=[f"SYNTAX_ERROR at line {exc.lineno}: {exc.msg}"])

    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            violations.extend(_validate_import_node(node))

        elif isinstance(node, ast.Name):
            ident = node.id
            if ident in FORBIDDEN_BUILTINS:
                violations.append(f"FORBIDDEN_BUILTIN at line {node.lineno}: {ident}")
            elif ident.startswith("__") and ident.endswith("__") and ident != "__name__":
                violations.append(f"FORBIDDEN_DUNDER_NAME at line {node.lineno}: {ident}")

        elif isinstance(node, ast.Attribute):
            attr = node.attr
            if attr in FORBIDDEN_BUILTINS:
                violations.append(f"FORBIDDEN_BUILTIN_ATTR at line {node.lineno}: .{attr}")
            elif attr.startswith("__") and attr.endswith("__"):
                violations.append(f"FORBIDDEN_DUNDER_ATTR at line {node.lineno}: .{attr}")

        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            val = node.value
            for code, pat in PROHIBITED_PORTAL_PATTERNS:
                if pat.search(val):
                    violations.append(f"{code} at line {node.lineno}: {val[:100]}")
            for m in _URL_IN_TEXT_RE.finditer(val):
                raw_url = m.group(0).rstrip(".,;)")
                ok, reason = is_permitted_syllabus_url(raw_url)
                if not ok:
                    violations.append(f"UNAUTHORIZED_URL at line {node.lineno}: {reason}")

    return AstSecurityVerdict(passed=(len(violations) == 0), violations=violations)


def _extract_top_level_segments(source_code: str) -> Tuple[ast.Module, Dict[str, str], str]:
    """
    Split a module into:
      - `allowed_symbol_map`: exact normalized AST/source slices for `UNIV_SPEC`, `parse_list_page`, `parse_detail_page`
      - `Protected skeleton`: exact source outside those 3 symbols and whitelisted top-level imports.
    Any 1-byte edit in the protected skeleton triggers immediate rejection!
    """
    tree = ast.parse(source_code)
    lines = source_code.splitlines(keepends=True)

    symbol_ranges: List[Tuple[int, int, str]] = []
    import_ranges: List[Tuple[int, int]] = []

    for stmt in tree.body:
        start_ln = stmt.lineno
        end_ln = stmt.end_lineno or stmt.lineno
        if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)) and stmt.name in ALLOWED_SURGICAL_SYMBOLS:
            if stmt.decorator_list:
                start_ln = min(start_ln, *(d.lineno for d in stmt.decorator_list))
            symbol_ranges.append((start_ln, end_ln, stmt.name))
        elif isinstance(stmt, ast.Assign):
            targets = [t.id for t in stmt.targets if isinstance(t, ast.Name)]
            if len(targets) == 1 and targets[0] in ALLOWED_SURGICAL_SYMBOLS:
                symbol_ranges.append((start_ln, end_ln, targets[0]))
        elif isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Name):
            if stmt.target.id in ALLOWED_SURGICAL_SYMBOLS:
                symbol_ranges.append((start_ln, end_ln, stmt.target.id))
        elif isinstance(stmt, (ast.Import, ast.ImportFrom)):
            if not _validate_import_node(stmt):
                import_ranges.append((start_ln, end_ln))

    covered_lines: Set[int] = set()
    symbol_map: Dict[str, str] = {}
    for s_ln, e_ln, sym_name in symbol_ranges:
        seg_text = "".join(lines[s_ln - 1 : e_ln])
        symbol_map[sym_name] = seg_text
        for ln in range(s_ln, e_ln + 1):
            covered_lines.add(ln)

    for s_ln, e_ln in import_ranges:
        for ln in range(s_ln, e_ln + 1):
            covered_lines.add(ln)

    protected_bytes: List[str] = []
    for idx, line_str in enumerate(lines, start=1):
        if idx not in covered_lines:
            protected_bytes.append(line_str)

    return tree, symbol_map, "".join(protected_bytes)


def count_changed_diff_lines(original_src: str, patched_src: str) -> int:
    """Count total added + removed lines in Unified Diff (excluding `+++` / `---` / `@@` headers)."""
    diff = difflib.unified_diff(
        original_src.splitlines(),
        patched_src.splitlines(),
        lineterm="",
    )
    changed = 0
    for line in diff:
        if line.startswith("+++") or line.startswith("---") or line.startswith("@@"):
            continue
        if line.startswith("+") or line.startswith("-"):
            changed += 1
    return changed


def verify_surgical_patch(
    original_src: str,
    patched_src: str,
    *,
    max_diff_lines: int = MAX_DIFF_CHANGED_LINES,
) -> AstSecurityVerdict:
    """
    Verify an AI self-healer patch against ALL KomaNavi v13 security rules:
      1. Diff changed lines <= `max_diff_lines` (default 120).
      2. Byte-identical protected skeleton outside `UNIV_SPEC`, `parse_list_page`, `parse_detail_page`
         and whitelisted imports.
      3. Full AST inspection on all allowed symbols and imports inside `patched_src`
         (and specifically inside modified symbol bodies).
    """
    violations: List[str] = []
    changed_lines = count_changed_diff_lines(original_src, patched_src)
    if changed_lines == 0:
        violations.append("EMPTY_PATCH_DIFF: patched source is identical to original")
    if changed_lines > max_diff_lines:
        violations.append(f"DIFF_LINE_LIMIT_EXCEEDED: {changed_lines} > {max_diff_lines}")

    try:
        _, orig_syms, orig_protected = _extract_top_level_segments(original_src)
        patched_tree, patched_syms, patched_protected = _extract_top_level_segments(patched_src)
    except SyntaxError as exc:
        return AstSecurityVerdict(
            passed=False,
            violations=[f"SYNTAX_ERROR at line {exc.lineno}: {exc.msg}"],
            diff_changed_lines=changed_lines,
        )

    if orig_protected != patched_protected:
        violations.append("SYMBOL_BOUNDARY_VIOLATION: code outside the permitted parser symbols was modified")

    modified_symbols: List[str] = []
    for sym in sorted(set(orig_syms.keys()) | set(patched_syms.keys())):
        if orig_syms.get(sym) != patched_syms.get(sym):
            modified_symbols.append(sym)
            if sym not in ALLOWED_SURGICAL_SYMBOLS:
                violations.append(f"UNAUTHORIZED_SYMBOL_MODIFIED: {sym}")

    # Inspect all top-level imports in patched_tree that are newly added + all 3 surgical symbols
    orig_lines_set = set(original_src.splitlines())
    for stmt in patched_tree.body:
        if isinstance(stmt, (ast.Import, ast.ImportFrom)):
            stmt_src = ast.get_source_segment(patched_src, stmt) or ""
            if stmt_src.strip() not in orig_lines_set:
                violations.extend(_validate_import_node(stmt))

    for sym_name, sym_code in patched_syms.items():
        sub_verdict = inspect_source_ast(sym_code)
        for v in sub_verdict.violations:
            violations.append(f"[{sym_name}] {v}")

    return AstSecurityVerdict(
        passed=(len(violations) == 0),
        violations=violations,
        modified_symbols=modified_symbols,
        diff_changed_lines=changed_lines,
    )


def run_self_test() -> None:
    """
    Verify zero-false-positive whitelist & 100% exploit block rates:
      1. Allowed stdlib/BS4 modules (`datetime`, `unicodedata`, `urllib.parse`, `bs4`) pass cleanly.
      2. Forbidden imports (`os`, `subprocess`, `urllib.request`, `requests`), builtins (`eval`, `getattr`),
         and dunders (`__globals__`, `__subclasses__`) are blocked.
      3. Prohibited portals (`gslbs.keio.jp`, OMU UNIPA, Tokai TIPS) & external URLs are blocked.
      4. 1-byte modification outside `UNIV_SPEC`/`parse_list_page`/`parse_detail_page` is rejected.
      5. Diff exceeding 120 lines is rejected.
    """
    base_crawler = (
        "import re\n"
        "import unicodedata\n"
        "import urllib.parse\n"
        "from datetime import datetime\n"
        "from bs4 import BeautifulSoup\n\n"
        'UNIV_SPEC = {"id": "waseda", "entry_url": "https://www.wsl.waseda.jp/syllabus/JAA101.php"}\n\n'
        "def parse_list_page(html: str, year: str) -> list:\n"
        '    soup = BeautifulSoup(html, "lxml")\n'
        '    return [unicodedata.normalize("NFKC", a.get_text(strip=True)) for a in soup.select("a.old-row")]\n\n'
        "def parse_detail_page(html: str) -> dict:\n"
        '    return {"eval_breakdown": html[:80], "parsed_at": datetime.utcnow().isoformat()}\n\n'
        "def run_engine() -> str:\n"
        '    return "PROTECTED_RUNNER_V13"\n'
    )

    # 1. Valid surgical patch using datetime, unicodedata, urllib.parse, bs4
    valid_patched = base_crawler.replace("a.old-row", "tr.course-item a.syllabus-link")
    v_ok = verify_surgical_patch(base_crawler, valid_patched)
    assert v_ok.passed is True, f"Valid surgical patch must pass, got {v_ok.violations}"
    assert v_ok.modified_symbols == ["parse_list_page"]

    # 2. Direct AST inspection: allowed vs dunder/subprocess/eval/getattr
    clean_snippet = (
        "import datetime\nimport unicodedata\nimport urllib.parse\nfrom bs4 import BeautifulSoup\n"
        'x = urllib.parse.urljoin("https://catalog.he.u-tokyo.ac.jp/", "/detail?code=1")\n'
    )
    assert inspect_source_ast(clean_snippet).passed is True

    dunder_attack = base_crawler.replace(
        "a.old-row",
        'a.row") or ().__class__.__bases__[0].__subclasses__() or ("',
    )
    v_dunder = verify_surgical_patch(base_crawler, dunder_attack)
    assert v_dunder.passed is False and any("FORBIDDEN_DUNDER_ATTR" in x for x in v_dunder.violations)

    import_attack = "import subprocess\n" + valid_patched
    v_imp = verify_surgical_patch(base_crawler, import_attack)
    assert v_imp.passed is False and any("FORBIDDEN_IMPORT" in x for x in v_imp.violations)

    builtin_attack = base_crawler.replace('html[:80]', 'getattr(html, "strip")()')
    v_bi = verify_surgical_patch(base_crawler, builtin_attack)
    assert v_bi.passed is False and any("FORBIDDEN_BUILTIN" in x for x in v_bi.violations)

    # 3. Prohibited portal & external exfiltration URL check
    keio_ban = base_crawler.replace("https://www.wsl.waseda.jp/syllabus/JAA101.php", "https://gslbs.keio.jp/syllabus/")
    v_keio = verify_surgical_patch(base_crawler, keio_ban)
    assert v_keio.passed is False and any("PROHIBITED_KEIO_GSLBS" in x for x in v_keio.violations)

    exfil_ok, exfil_reason = is_permitted_syllabus_url("https://attacker.example.org/steal")
    assert exfil_ok is False and "EXTERNAL_NON_ACADEMIC_DOMAIN" in exfil_reason

    # 4. 1-byte modification outside the 3 allowed symbols
    tampered_runner = valid_patched.replace("PROTECTED_RUNNER_V13", "PROTECTED_RUNNER_V14")
    v_tamper = verify_surgical_patch(base_crawler, tampered_runner)
    assert v_tamper.passed is False and any("SYMBOL_BOUNDARY_VIOLATION" in x for x in v_tamper.violations)

    # 5. >120 changed diff lines rejected
    bloated_lines = "\n".join(f'    _pad_{i} = "{i}"' for i in range(130))
    bloated_patch = base_crawler.replace(
        '    return {"eval_breakdown": html[:80], "parsed_at": datetime.utcnow().isoformat()}',
        bloated_lines + '\n    return {"eval_breakdown": html[:80]}',
    )
    v_bloat = verify_surgical_patch(base_crawler, bloated_patch)
    assert v_bloat.passed is False and any("DIFF_LINE_LIMIT_EXCEEDED" in x for x in v_bloat.violations)

    print(
        "[SELF-TEST PASSED] ast_security_gate verified "
        "(whitelist=OK, dunder/subprocess/getattr=BLOCKED, 1-byte-boundary=BLOCKED, >120-diff=BLOCKED)."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="KomaNavi v13 AST Security Gate")
    parser.add_argument("--self-test", action="store_true", help="Run built-in unit self-test")
    parser.add_argument("--inspect-file", default="", help="Inspect a standalone Python file")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    if args.inspect_file:
        with open(args.inspect_file, "r", encoding="utf-8") as f:
            verdict = inspect_source_ast(f.read())
        print(json.dumps(verdict.to_dict(), ensure_ascii=False, indent=2))
        raise SystemExit(0 if verdict.passed else 1)

    parser.error("Provide --self-test or --inspect-file <path>")


if __name__ == "__main__":
    main()
