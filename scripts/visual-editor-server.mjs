import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const PORT = Number(process.env.VISUAL_EDITOR_PORT || 3210);
const HOST = '127.0.0.1';
const ROOT_DIR = path.resolve(process.cwd());
const SRC_DIR = path.resolve(ROOT_DIR, 'src');

/** Keep recent save snapshots in memory so a user can undo the last Save to disk. */
const saveHistoryStack = [];
const MAX_HISTORY_BATCHES = 20;

const REACT_FRAMEWORK_COMPONENTS = new Set([
  'InnerLayoutRouter',
  'OuterLayoutRouter',
  'RenderFromTemplateContext',
  'ScrollAndFocusHandler',
  'InnerScrollAndFocusHandler',
  'RedirectErrorBoundary',
  'RedirectBoundary',
  'HTTPAccessFallbackErrorBoundary',
  'HTTPAccessFallbackBoundary',
  'LoadingBoundary',
  'ErrorBoundary',
  'ErrorBoundaryHandler',
  'HotReload',
  'Router',
  'AppRouter',
  'ServerRoot',
  'RootErrorBoundary',
  'ClientPageRoot',
  'RootLayout',
  'ModalPortal',
  'VisualEditorHost',
  'Fragment',
  'Suspense',
]);

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, status, data) {
  setCorsHeaders(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function isInsideSrc(filePath) {
  const resolved = path.resolve(filePath);
  return resolved.startsWith(SRC_DIR + path.sep) || resolved === SRC_DIR;
}

function walkFiles(dir, exts) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function normalizeWs(str) {
  return String(str || '').replace(/\s+/g, ' ').trim();
}

function tokenizeClass(cls) {
  return new Set(
    String(cls || '')
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t && !t.startsWith('ve-'))
  );
}

function getLineCol(sf, pos) {
  const lc = sf.getLineAndCharacterOfPosition(pos);
  return { line: lc.line + 1, col: lc.character + 1 };
}

function extractOwnerSpans(sf) {
  const spans = [];
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      spans.push({ name: node.name.text, start: node.getStart(sf), end: node.getEnd() });
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      spans.push({ name: node.name.text, start: node.getStart(sf), end: node.getEnd() });
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return spans;
}

function findEnclosingComponent(spans, pos) {
  let best = null;
  for (const sp of spans) {
    if (pos >= sp.start && pos <= sp.end) {
      if (!best || sp.end - sp.start < best.end - best.start) {
        best = sp;
      }
    }
  }
  return best ? best.name : null;
}

function isInsideMapCallback(node) {
  let cur = node.parent;
  while (cur) {
    if (
      ts.isCallExpression(cur) &&
      ts.isPropertyAccessExpression(cur.expression) &&
      cur.expression.name.text === 'map'
    ) {
      return true;
    }
    cur = cur.parent;
  }
  return false;
}

function getOpeningElement(node) {
  if (ts.isJsxElement(node)) return node.openingElement;
  if (ts.isJsxSelfClosingElement(node)) return node;
  return null;
}

function getAttribute(opening, attrName) {
  for (const prop of opening.attributes.properties) {
    if (ts.isJsxAttribute(prop) && prop.name.getText() === attrName) {
      return prop;
    }
  }
  return null;
}

function extractStaticStringPieces(expr) {
  if (!expr) return '';
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    return expr.text;
  }
  if (ts.isJsxExpression(expr) && expr.expression) {
    return extractStaticStringPieces(expr.expression);
  }
  if (ts.isTemplateExpression(expr)) {
    let out = expr.head.text;
    for (const span of expr.templateSpans) {
      out += ' ' + extractStaticStringPieces(span.expression) + ' ' + span.literal.text;
    }
    return out;
  }
  if (ts.isConditionalExpression(expr)) {
    return `${extractStaticStringPieces(expr.whenTrue)} ${extractStaticStringPieces(expr.whenFalse)}`;
  }
  if (ts.isBinaryExpression(expr)) {
    return `${extractStaticStringPieces(expr.left)} ${extractStaticStringPieces(expr.right)}`;
  }
  if (ts.isCallExpression(expr)) {
    return expr.arguments.map(extractStaticStringPieces).join(' ');
  }
  return '';
}

function getAttrStaticText(opening, attrName) {
  const attr = getAttribute(opening, attrName);
  if (!attr || !attr.initializer) return '';
  return extractStaticStringPieces(attr.initializer);
}

function normalizeJsxText(raw) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const cleaned = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/\t/g, ' ');
    if (i > 0) line = line.trimStart();
    if (i < lines.length - 1) line = line.trimEnd();
    if (line !== '') cleaned.push(line);
  }
  return cleaned.join(' ');
}

function extractJsxTextContent(node, sf, directOnly = false) {
  if (ts.isJsxSelfClosingElement(node)) {
    return node.tagName.getText(sf) === 'br' ? '\n' : '';
  }
  if (!ts.isJsxElement(node)) return '';
  let out = '';
  for (const child of node.children) {
    if (ts.isJsxText(child)) {
      out += normalizeJsxText(child.getText(sf));
    } else if (ts.isJsxSelfClosingElement(child)) {
      if (child.tagName.getText(sf) === 'br') out += '\n';
    } else if (ts.isJsxElement(child)) {
      if (child.openingElement.tagName.getText(sf) === 'br') {
        out += '\n';
      } else if (!directOnly) {
        out += extractJsxTextContent(child, sf, false);
      }
    } else if (ts.isJsxExpression(child) && child.expression) {
      if (ts.isStringLiteral(child.expression) || ts.isNoSubstitutionTemplateLiteral(child.expression)) {
        out += child.expression.text;
      }
    }
  }
  return out.trim();
}

function parseDebugSourceHints(debugSources = []) {
  const hints = [];
  for (const entry of debugSources) {
    const str = String(entry || '');
    const m = str.match(/src[\\/]([^:)]+\.tsx?):(\d+):(\d+)/i);
    if (m) {
      hints.push({
        relPath: path.normalize(path.join('src', m[1])),
        line: Number(m[2]),
      });
    }
  }
  return hints;
}

function findMatchingJsxNode(target, parsedFiles) {
  const appOwners = (target.ownerComponents || []).filter((n) => n && !REACT_FRAMEWORK_COMPONENTS.has(n));
  const primaryOwner = appOwners[0] || null;
  const debugHints = parseDebugSourceHints(target.debugSources);
  const targetTokens = tokenizeClass(target.originalClassName);
  const targetDirect = normalizeWs(target.originalDirectText);
  const targetFull = normalizeWs(target.originalFullText);
  const parentTokens = tokenizeClass(target.parentClassName);

  const candidates = [];

  for (const fileObj of parsedFiles) {
    const { filePath, relPath, sf, spans } = fileObj;
    const fileHasPrimaryOwner = primaryOwner ? spans.some((s) => s.name === primaryOwner) : false;
    const fileHint = debugHints.find((h) => relPath.endsWith(h.relPath) || h.relPath.endsWith(relPath));

    function visit(node) {
      const opening = getOpeningElement(node);
      if (opening && opening.tagName.getText(sf) === target.tagName) {
        let score = 0;
        const pos = opening.getStart(sf);
        const { line } = getLineCol(sf, pos);
        const enclosing = findEnclosingComponent(spans, pos);

        if (enclosing && primaryOwner && enclosing === primaryOwner) {
          score += 140;
        } else if (enclosing && appOwners.includes(enclosing)) {
          score += 65;
        } else if (fileHasPrimaryOwner) {
          score += 30;
        }

        if (fileHint) {
          score += 40;
          if (Math.abs(line - fileHint.line) <= 3) {
            score += 120;
          }
        }

        const idVal = getAttrStaticText(opening, 'id').trim();
        if (target.originalId && idVal && idVal === target.originalId) {
          score += 160;
        }

        const ariaVal = getAttrStaticText(opening, 'aria-label').trim();
        if (target.originalAriaLabel && ariaVal && ariaVal === target.originalAriaLabel) {
          score += 110;
        }

        const nodeClassRaw = getAttrStaticText(opening, 'className');
        const nodeTokens = tokenizeClass(nodeClassRaw);
        if (targetTokens.size > 0 && nodeTokens.size > 0) {
          let overlap = 0;
          for (const t of nodeTokens) {
            if (targetTokens.has(t)) overlap++;
          }
          const union = new Set([...targetTokens, ...nodeTokens]).size;
          const ratio = union > 0 ? overlap / union : 0;
          score += Math.round(ratio * 95);
          if (overlap === nodeTokens.size && overlap === targetTokens.size) {
            score += 20;
          }
        } else if (targetTokens.size === 0 && nodeTokens.size === 0) {
          score += 15;
        }

        const nodeDirect = normalizeWs(extractJsxTextContent(node, sf, true));
        const nodeFull = normalizeWs(extractJsxTextContent(node, sf, false));

        if (targetDirect && nodeDirect) {
          if (nodeDirect === targetDirect) score += 125;
          else if (nodeDirect.includes(targetDirect) || targetDirect.includes(nodeDirect)) score += 45;
        }
        if (targetFull && nodeFull) {
          if (nodeFull === targetFull) score += 95;
          else if (nodeFull.includes(targetFull) || targetFull.includes(nodeFull)) score += 35;
        }

        if (node.parent) {
          const pOpening = getOpeningElement(node.parent);
          if (pOpening && pOpening.tagName.getText(sf) === target.parentTagName) {
            score += 15;
            const pTokens = tokenizeClass(getAttrStaticText(pOpening, 'className'));
            if (pTokens.size > 0 && parentTokens.size > 0) {
              let pOverlap = 0;
              for (const t of pTokens) {
                if (parentTokens.has(t)) pOverlap++;
              }
              if (pOverlap > 0) score += Math.round((pOverlap / Math.max(pTokens.size, parentTokens.size)) * 20);
            }
          }
        }

        if (score >= 60) {
          candidates.push({
            filePath,
            relPath,
            sf,
            node,
            opening,
            score,
            line,
            enclosing,
            inMap: isInsideMapCallback(node),
          });
        }
      }
      ts.forEachChild(node, visit);
    }

    visit(sf);
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score || a.line - b.line);
  const topScore = candidates[0].score;
  const topTies = candidates.filter((c) => topScore - c.score <= 2);
  const idx = Math.max(0, Math.min(Number(target.occurrenceIndex || 0), topTies.length - 1));
  return topTies[idx];
}

function jsStringLiteral(str) {
  return `'${String(str)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '')
    .replace(/\n/g, '\\n')}'`;
}

function buildUpdatedStyleAttrText(existingAttr, stylePatch, sf, content) {
  const entries = new Map();
  const spreadParts = [];

  if (existingAttr && existingAttr.initializer && ts.isJsxExpression(existingAttr.initializer)) {
    const expr = existingAttr.initializer.expression;
    if (expr && ts.isObjectLiteralExpression(expr)) {
      for (const prop of expr.properties) {
        if (ts.isPropertyAssignment(prop)) {
          const key = ts.isIdentifier(prop.name)
            ? prop.name.text
            : ts.isStringLiteral(prop.name)
              ? prop.name.text
              : prop.name.getText(sf);
          entries.set(key, prop.initializer.getText(sf));
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          entries.set(prop.name.text, prop.name.text);
        } else {
          spreadParts.push(prop.getText(sf));
        }
      }
    } else if (expr) {
      spreadParts.push(`...(${expr.getText(sf)})`);
    }
  }

  for (const [k, rawVal] of Object.entries(stylePatch || {})) {
    if (rawVal === null || rawVal === undefined || rawVal === '' || rawVal === '__RESET__') {
      entries.delete(k);
    } else {
      entries.set(k, jsStringLiteral(rawVal));
    }
  }

  if (entries.size === 0 && spreadParts.length === 0) {
    return null;
  }

  const parts = [
    ...spreadParts,
    ...Array.from(entries.entries()).map(([k, valText]) => {
      const safeKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : jsStringLiteral(k);
      return `${safeKey}: ${valText}`;
    }),
  ];
  return `style={{ ${parts.join(', ')} }}`;
}

function applyTextEditsDescending(content, replacements) {
  const sorted = [...replacements].sort((a, b) => b.start - a.start);
  let out = content;
  for (const rep of sorted) {
    out = out.slice(0, rep.start) + rep.text + out.slice(rep.end);
  }
  return out;
}

function encodeJsxLines(text) {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  return lines
    .map((line) => {
      if (line === '') return '';
      if (/[{}<>]/.test(line)) {
        return `{${jsStringLiteral(line)}}`;
      }
      return line;
    })
    .join('<br />');
}

function patchClassNameIfNeeded(opening, stylePatch, sf) {
  if (!stylePatch || !stylePatch.borderColor) return null;
  const attr = getAttribute(opening, 'className');
  if (!attr || !attr.initializer || !ts.isStringLiteral(attr.initializer)) return null;
  const orig = attr.initializer.text;
  const tokens = orig.split(/\s+/);
  const filtered = tokens.filter((t) => !/^border-(?:\[#E4E4E7\]|\[#D4D4D8\]|transparent)$/.test(t));
  if (filtered.length === tokens.length) return null;
  return {
    start: attr.initializer.getStart(sf),
    end: attr.initializer.getEnd(),
    text: jsStringLiteral(filtered.join(' ')),
  };
}

function applyStylePatchToOpening(content, sf, opening, stylePatch) {
  const replacements = [];
  const styleAttr = getAttribute(opening, 'style');
  const nextStyleText = buildUpdatedStyleAttrText(styleAttr, stylePatch, sf, content);

  if (styleAttr) {
    if (nextStyleText === null) {
      const startWithLeadingSpace = content[styleAttr.getStart(sf) - 1] === ' '
        ? styleAttr.getStart(sf) - 1
        : styleAttr.getStart(sf);
      replacements.push({ start: startWithLeadingSpace, end: styleAttr.getEnd(), text: '' });
    } else {
      replacements.push({
        start: styleAttr.getStart(sf),
        end: styleAttr.getEnd(),
        text: nextStyleText,
      });
    }
  } else if (nextStyleText !== null) {
    const insertPos = ts.isJsxSelfClosingElement(opening)
      ? opening.getEnd() - 2
      : opening.getEnd() - 1;
    const needsSpace = insertPos > 0 && !/\s/.test(content[insertPos - 1]);
    replacements.push({
      start: insertPos,
      end: insertPos,
      text: `${needsSpace ? ' ' : ''}${nextStyleText}${ts.isJsxSelfClosingElement(opening) ? ' ' : ''}`,
    });
  }

  const clsPatch = patchClassNameIfNeeded(opening, stylePatch, sf);
  if (clsPatch) replacements.push(clsPatch);

  return applyTextEditsDescending(content, replacements);
}

function findDirectTextSpanInJsx(node, sf) {
  if (!ts.isJsxElement(node)) return null;
  const children = node.children;
  let firstTextIdx = -1;
  let lastTextIdx = -1;

  const isTextLikeChild = (child) => {
    if (ts.isJsxText(child)) return child.getText(sf).trim().length > 0;
    if (ts.isJsxSelfClosingElement(child) && child.tagName.getText(sf) === 'br') return true;
    if (ts.isJsxElement(child) && child.openingElement.tagName.getText(sf) === 'br') return true;
    if (
      ts.isJsxExpression(child) &&
      child.expression &&
      (ts.isStringLiteral(child.expression) || ts.isNoSubstitutionTemplateLiteral(child.expression))
    ) {
      return true;
    }
    return false;
  };

  for (let i = 0; i < children.length; i++) {
    if (isTextLikeChild(children[i])) {
      if (firstTextIdx === -1) firstTextIdx = i;
      lastTextIdx = i;
    }
  }

  if (firstTextIdx !== -1) {
    // Only replace contiguous text/br spans if there is no non-text element embedded between firstTextIdx and lastTextIdx
    let hasEmbeddedElement = false;
    for (let i = firstTextIdx; i <= lastTextIdx; i++) {
      const ch = children[i];
      if (!isTextLikeChild(ch) && !(ts.isJsxText(ch) && ch.getText(sf).trim() === '')) {
        hasEmbeddedElement = true;
        break;
      }
    }
    if (!hasEmbeddedElement) {
      return {
        start: children[firstTextIdx].getStart(sf),
        end: children[lastTextIdx].getEnd(),
      };
    }
  }
  return null;
}

function findMatchingStringLiteralInFiles(fromText, preferredFile, preferredEnclosing, allFiles) {
  const targetNorm = normalizeWs(fromText);
  if (!targetNorm) return null;

  const searchOrder = [];
  if (preferredFile) searchOrder.push(preferredFile);
  for (const f of allFiles) {
    if (f.filePath !== preferredFile?.filePath && f.relPath.startsWith(`src${path.sep}data`)) {
      searchOrder.push(f);
    }
  }
  for (const f of allFiles) {
    if (f.filePath !== preferredFile?.filePath && !f.relPath.startsWith(`src${path.sep}data`)) {
      searchOrder.push(f);
    }
  }

  for (const f of searchOrder) {
    const matches = [];
    function visit(n) {
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
        if (normalizeWs(n.text) === targetNorm) {
          matches.push(n);
        }
      }
      ts.forEachChild(n, visit);
    }
    visit(f.sf);
    if (matches.length > 0) {
      // Prefer match inside enclosing component if available
      if (f.filePath === preferredFile?.filePath && preferredEnclosing) {
        const sp = f.spans.find((s) => s.name === preferredEnclosing);
        if (sp) {
          const inner = matches.find((m) => m.getStart(f.sf) >= sp.start && m.getEnd() <= sp.end);
          if (inner) return { fileObj: f, literalNode: inner };
        }
      }
      return { fileObj: f, literalNode: matches[0] };
    }
  }
  return null;
}

function verifyTsxSyntax(filePath, content) {
  const kind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, kind);
  return sf.parseDiagnostics.length === 0;
}

function parseAllSrcFiles() {
  const files = walkFiles(SRC_DIR, ['.tsx', '.ts']);
  return files.map((filePath) => {
    const content = fs.readFileSync(filePath, 'utf8');
    const kind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, kind);
    return {
      filePath,
      relPath: path.relative(ROOT_DIR, filePath),
      content,
      sf,
      spans: filePath.endsWith('.tsx') ? extractOwnerSpans(sf) : [],
    };
  });
}

function applySingleOperation(op, backupsMap) {
  const allFiles = parseAllSrcFiles();
  const tsxFiles = allFiles.filter((f) => f.filePath.endsWith('.tsx'));
  const match = findMatchingJsxNode(op.target, tsxFiles);

  if (!match) {
    return {
      ok: false,
      reason: `대상 요소(${op.target.tagName}: "${(op.target.originalDirectText || op.target.originalFullText || '').slice(0, 24)}")의 정확한 소스코드를 찾지 못했습니다.`,
    };
  }

  const fileObj = allFiles.find((f) => f.filePath === match.filePath);
  let nextContent = fileObj.content;
  const originalContent = backupsMap.has(fileObj.filePath) ? backupsMap.get(fileObj.filePath) : fileObj.content;
  const recordBackup = (fp, orig) => {
    if (!backupsMap.has(fp)) backupsMap.set(fp, orig);
  };

  if (op.kind === 'hide') {
    const patch = { display: 'none' };
    nextContent = applyStylePatchToOpening(nextContent, match.sf, match.opening, patch);
    if (!verifyTsxSyntax(fileObj.filePath, nextContent)) {
      return { ok: false, reason: '숨기기 반영 중 문법 오류가 감지되어 취소되었습니다.' };
    }
    recordBackup(fileObj.filePath, originalContent);
    fs.writeFileSync(fileObj.filePath, nextContent, 'utf8');
    return { ok: true, file: match.relPath, line: match.line, action: 'hide' };
  }

  if (op.kind === 'duplicate') {
    if (match.inMap) {
      return {
        ok: false,
        reason: `${match.relPath}:${match.line} 요소는 반복 목록(.map) 내부에 있어 자동 JSX 복제 시 목록 전체가 복제될 수 있어 건너뛰었습니다.`,
      };
    }

    const nodeStart = match.node.getStart(match.sf);
    const nodeEnd = match.node.getEnd();
    let clonedText = nextContent.slice(nodeStart, nodeEnd);

    // Apply clone's own style/text edits directly onto the cloned snippet before inserting
    const cloneSf = ts.createSourceFile('clone.tsx', clonedText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const cloneRoot = cloneSf.statements[0]?.expression;
    if (cloneRoot) {
      const cloneOpening = getOpeningElement(cloneRoot);
      if (cloneOpening && op.cloneStylePatch && Object.keys(op.cloneStylePatch).length > 0) {
        clonedText = applyStylePatchToOpening(clonedText, cloneSf, cloneOpening, op.cloneStylePatch);
      }
      if (op.cloneTextChange && op.cloneTextChange.toText !== undefined) {
        const cloneSf2 = ts.createSourceFile('clone2.tsx', clonedText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
        const cloneRoot2 = cloneSf2.statements[0]?.expression;
        if (cloneRoot2) {
          const textSpan = findDirectTextSpanInJsx(cloneRoot2, cloneSf2);
          if (textSpan) {
            clonedText =
              clonedText.slice(0, textSpan.start) +
              encodeJsxLines(op.cloneTextChange.toText) +
              clonedText.slice(textSpan.end);
          } else if (op.cloneTextChange.fromText) {
            const lit = findMatchingStringLiteralInFiles(
              op.cloneTextChange.fromText,
              { filePath: 'clone2.tsx', relPath: 'clone2.tsx', content: clonedText, sf: cloneSf2, spans: [] },
              null,
              []
            );
            if (lit) {
              clonedText =
                clonedText.slice(0, lit.literalNode.getStart(cloneSf2)) +
                jsStringLiteral(op.cloneTextChange.toText) +
                clonedText.slice(lit.literalNode.getEnd());
            }
          }
        }
      }
    }

    // Match indentation of original node line
    const lineStart = nextContent.lastIndexOf('\n', nodeStart - 1) + 1;
    const indent = nextContent.slice(lineStart, nodeStart).match(/^\s*/)?.[0] || '';
    const parent = match.node.parent;
    const canInsertSiblingDirectly = ts.isJsxElement(parent) || ts.isJsxFragment(parent);

    if (canInsertSiblingDirectly) {
      nextContent = nextContent.slice(0, nodeEnd) + '\n' + indent + clonedText + nextContent.slice(nodeEnd);
    } else {
      const origText = nextContent.slice(nodeStart, nodeEnd);
      nextContent =
        nextContent.slice(0, nodeStart) +
        `<>\n${indent}  ${origText}\n${indent}  ${clonedText}\n${indent}</>` +
        nextContent.slice(nodeEnd);
    }

    if (!verifyTsxSyntax(fileObj.filePath, nextContent)) {
      return { ok: false, reason: '복제 반영 중 문법 오류가 감지되어 취소되었습니다.' };
    }
    recordBackup(fileObj.filePath, originalContent);
    fs.writeFileSync(fileObj.filePath, nextContent, 'utf8');
    return { ok: true, file: match.relPath, line: match.line, action: 'duplicate' };
  }

  // Default: 'update' (stylePatch and/or textChange)
  let updatedFiles = [];
  const stylePatchToApply = { ...(op.stylePatch || {}) };

  if (op.textChange && op.textChange.toText !== undefined) {
    const textSpan = findDirectTextSpanInJsx(match.node, match.sf);
    if (textSpan) {
      nextContent =
        nextContent.slice(0, textSpan.start) +
        encodeJsxLines(op.textChange.toText) +
        nextContent.slice(textSpan.end);
    } else {
      // Try finding matching string literal in component or src/data
      const litMatch = findMatchingStringLiteralInFiles(
        op.textChange.fromText,
        fileObj,
        match.enclosing,
        allFiles
      );
      if (litMatch) {
        const lf = litMatch.fileObj;
        const litOrig = backupsMap.has(lf.filePath) ? backupsMap.get(lf.filePath) : lf.content;
        const litNext =
          lf.content.slice(0, litMatch.literalNode.getStart(lf.sf)) +
          jsStringLiteral(op.textChange.toText) +
          lf.content.slice(litMatch.literalNode.getEnd());

        if (!verifyTsxSyntax(lf.filePath, litNext)) {
          return { ok: false, reason: '텍스트 변경 중 문법 오류가 감지되어 취소되었습니다.' };
        }
        if (lf.filePath === fileObj.filePath) {
          nextContent = litNext;
        } else {
          recordBackup(lf.filePath, litOrig);
          fs.writeFileSync(lf.filePath, litNext, 'utf8');
          updatedFiles.push(lf.relPath);
        }
        if (String(op.textChange.toText).includes('\n') && !stylePatchToApply.whiteSpace) {
          stylePatchToApply.whiteSpace = 'pre-line';
        }
      } else {
        return {
          ok: false,
          reason: `${match.relPath}:${match.line} 요소의 텍스트는 동적 데이터에서 생성되어 코드 자동 치환을 건너뛰었습니다.`,
        };
      }
    }
  }

  if (Object.keys(stylePatchToApply).length > 0) {
    // Re-parse nextContent if text edit shifted offsets
    const sf2 = ts.createSourceFile(fileObj.filePath, nextContent, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const spans2 = extractOwnerSpans(sf2);
    const match2 = findMatchingJsxNode(
      {
        ...op.target,
        ...(op.textChange?.toText !== undefined
          ? { originalDirectText: op.textChange.toText, originalFullText: op.textChange.toText }
          : {}),
      },
      [{ filePath: fileObj.filePath, relPath: match.relPath, content: nextContent, sf: sf2, spans: spans2 }]
    );
    const openingToEdit = match2 ? match2.opening : match.opening;
    const sfToUse = match2 ? sf2 : match.sf;
    nextContent = applyStylePatchToOpening(nextContent, sfToUse, openingToEdit, stylePatchToApply);
  }

  if (nextContent !== fileObj.content) {
    if (!verifyTsxSyntax(fileObj.filePath, nextContent)) {
      return { ok: false, reason: '스타일/텍스트 반영 중 문법 오류가 감지되어 취소되었습니다.' };
    }
    recordBackup(fileObj.filePath, originalContent);
    fs.writeFileSync(fileObj.filePath, nextContent, 'utf8');
    if (!updatedFiles.includes(match.relPath)) updatedFiles.push(match.relPath);
  }

  return { ok: true, file: updatedFiles.join(', ') || match.relPath, line: match.line, action: 'update' };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    setCorsHeaders(res);
    res.writeHead(204);
    res.end();
    return;
  }

  const reqUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && reqUrl.pathname === '/api/visual-editor/health') {
    sendJson(res, 200, {
      ok: true,
      port: PORT,
      canRevertLastSave: saveHistoryStack.length > 0,
    });
    return;
  }

  if (req.method === 'POST' && reqUrl.pathname === '/api/visual-editor/save') {
    try {
      const body = await readJsonBody(req);
      const operations = Array.isArray(body.operations) ? body.operations : [];
      if (operations.length === 0) {
        sendJson(res, 400, { ok: false, error: '저장할 변경 내역이 없습니다.' });
        return;
      }

      const backupsMap = new Map();
      const applied = [];
      const warnings = [];

      for (const op of operations) {
        const result = applySingleOperation(op, backupsMap);
        if (result.ok) {
          applied.push(result);
        } else {
          warnings.push(result.reason);
        }
      }

      if (backupsMap.size > 0) {
        for (const fp of backupsMap.keys()) {
          if (!isInsideSrc(fp)) {
            throw new Error(`Unsafe write blocked: ${fp}`);
          }
        }
        saveHistoryStack.push(backupsMap);
        if (saveHistoryStack.length > MAX_HISTORY_BATCHES) {
          saveHistoryStack.shift();
        }
      }

      sendJson(res, 200, {
        ok: applied.length > 0,
        appliedCount: applied.length,
        appliedFiles: Array.from(new Set(applied.map((a) => a.file))),
        warnings,
        canRevertLastSave: saveHistoryStack.length > 0,
      });
    } catch (err) {
      sendJson(res, 500, {
        ok: false,
        error: err instanceof Error ? err.message : '파일 저장 중 오류가 발생했습니다.',
      });
    }
    return;
  }

  if (req.method === 'POST' && reqUrl.pathname === '/api/visual-editor/koma-overlay') {
    try {
      const body = await readJsonBody(req);
      const clamp = (n, min, max, fallback) => {
        const v = Number(n);
        return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
      };
      const weights = new Set([500, 600, 700, 800, 900]);
      const aligns = new Set(['left', 'center', 'right']);
      const style = {
        bottomPx: clamp(body.bottomPx, 4, 160, 14),
        horizontalPx: clamp(body.horizontalPx, 4, 120, 16),
        nameSizePx: clamp(body.nameSizePx, 14, 34, 20),
        facultySizePx: clamp(body.facultySizePx, 10, 24, 13.5),
        fontWeight: weights.has(Number(body.fontWeight)) ? Number(body.fontWeight) : 700,
        align: aligns.has(body.align) ? body.align : 'right',
      };
      const targetPath = path.resolve(SRC_DIR, 'data', 'komaOverlayConfig.ts');
      if (!isInsideSrc(targetPath)) {
        throw new Error('Unsafe path');
      }
      const code = `export type KomaOverlayWeight = 500 | 600 | 700 | 800 | 900;
export type KomaOverlayAlign = 'left' | 'center' | 'right';

export interface KomaCardOverlayStyle {
  bottomPx: number;
  horizontalPx: number;
  nameSizePx: number;
  facultySizePx: number;
  fontWeight: KomaOverlayWeight;
  align: KomaOverlayAlign;
}

export const DEFAULT_KOMA_CARD_OVERLAY_STYLE: KomaCardOverlayStyle = {
  bottomPx: ${style.bottomPx},
  horizontalPx: ${style.horizontalPx},
  nameSizePx: ${style.nameSizePx},
  facultySizePx: ${style.facultySizePx},
  fontWeight: ${style.fontWeight},
  align: '${style.align}',
};
`;
      fs.writeFileSync(targetPath, code, 'utf8');
      sendJson(res, 200, { ok: true, style });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Save failed' });
    }
    return;
  }

  if (req.method === 'POST' && reqUrl.pathname === '/api/visual-editor/revert-last') {
    const batch = saveHistoryStack.pop();
    if (!batch) {
      sendJson(res, 400, { ok: false, error: '되돌릴 저장 기록이 없습니다.' });
      return;
    }
    const restoredFiles = [];
    for (const [fp, origContent] of batch.entries()) {
      if (!isInsideSrc(fp)) continue;
      fs.writeFileSync(fp, origContent, 'utf8');
      restoredFiles.push(path.relative(ROOT_DIR, fp));
    }
    sendJson(res, 200, {
      ok: true,
      restoredFiles,
      canRevertLastSave: saveHistoryStack.length > 0,
    });
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Not Found' });
});

server.listen(PORT, HOST, () => {
  console.log(`[visual-editor-api] listening on http://${HOST}:${PORT}`);
});
