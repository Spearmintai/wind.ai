/**
 * Zero-Dependency Structural Code Normalizer & Renamed-Clone Detector (`src/ast-diff.mjs`)
 *
 * Copycat / wrapper repos rename variables, rewrite comments, and reformat whitespace so naive
 * `git diff` misses them. This module strips comments & literals, normalizes user identifiers
 * positionally while preserving control-flow keywords & operators, and computes k-gram structural
 * shingle similarity alongside raw lexical similarity.
 *
 * High structural similarity + low raw lexical similarity = Renamed Clone Smoking Gun!
 */

import crypto from 'node:crypto';

const KEYWORDS = new Set([
  // JS/TS
  'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue',
  'return', 'try', 'catch', 'finally', 'throw', 'async', 'await', 'function', 'class',
  'extends', 'implements', 'interface', 'type', 'enum', 'const', 'let', 'var', 'new',
  'import', 'export', 'from', 'as', 'yield', 'typeof', 'instanceof', 'in', 'of', 'null',
  'undefined', 'true', 'false', 'this', 'super', 'static', 'public', 'private', 'protected',
  // Python
  'def', 'elif', 'except', 'raise', 'with', 'pass', 'lambda', 'global', 'nonlocal', 'None',
  'True', 'False', 'and', 'or', 'not', 'is', 'assert', 'self',
  // Rust / Go / C-like
  'fn', 'pub', 'struct', 'impl', 'trait', 'match', 'loop', 'mut', 'ref', 'mod', 'use',
  'func', 'package', 'defer', 'go', 'chan', 'select', 'range', 'map', 'void', 'int', 'bool', 'string',
]);

function stripCommentsAndStrings(code) {
  let out = String(code || '');
  // Block comments /* ... */ and Python triple quotes
  out = out.replace(/\/\*[\s\S]*?\*\//g, ' ');
  out = out.replace(/"""[\s\S]*?"""/g, ' $STR ');
  out = out.replace(/'''[\s\S]*?'''/g, ' $STR ');
  // Line comments // and #
  out = out.replace(/\/\/[^\n]*/g, ' ');
  out = out.replace(/(^|\s)#[^\n]*/g, '$1 ');
  // Strings & template literals
  out = out.replace(/`(?:\\[\s\S]|[^`\\])*`/g, ' $STR ');
  out = out.replace(/"(?:\\.|[^"\\])*"/g, ' $STR ');
  out = out.replace(/'(?:\\.|[^'\\])*'/g, ' $STR ');
  // Numbers
  out = out.replace(/\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/g, ' $NUM ');
  return out;
}

/**
 * Tokenize source code into:
 *   - rawTokens: original identifiers + keywords + operators
 *   - structuralTokens: keywords + operators + scope-normalized placeholders ($ID)
 */
export function normalizeCodeStructure(source) {
  const cleaned = stripCommentsAndStrings(source);
  const rawMatches = cleaned.match(/\$STR|\$NUM|===|!==|==|!=|<=|>=|=>|&&|\|\||->|::|[A-Za-z_][A-Za-z0-9_]*|[{}()[\].,:;?+-/*%<>!=&|^~]/g) || [];

  const rawTokens = [];
  const structuralTokens = [];

  for (const tok of rawMatches) {
    rawTokens.push(tok);
    if (tok === '$STR' || tok === '$NUM' || KEYWORDS.has(tok) || !/^[A-Za-z_]/.test(tok)) {
      structuralTokens.push(tok);
    } else {
      structuralTokens.push('$ID');
    }
  }

  return { rawTokens, structuralTokens };
}

/**
 * Extract lightweight function / method signatures (name + param count).
 */
export function extractFunctionSignatures(source) {
  const sigs = [];
  const cleaned = stripCommentsAndStrings(source);
  const patterns = [
    /\b(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/g,
    /\bdef\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/g,
    /\bfn\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/g,
    /\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/g,
    /\b(?:const|let|var)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:async\s+)?\(([^)]*)\)\s*=>/g,
  ];
  for (const re of patterns) {
    for (const m of cleaned.matchAll(re)) {
      const params = m[2].trim() ? m[2].split(',').map((p) => p.trim()).filter(Boolean) : [];
      sigs.push({ name: m[1], arity: params.length });
    }
  }
  return sigs.slice(0, 60);
}

/**
 * Compute k-gram structural fingerprints (8-byte hex hashes) for clone matching.
 */
export function shingleFingerprints(tokens, k = 7) {
  const set = new Set();
  if (!Array.isArray(tokens) || tokens.length < k) {
    if (Array.isArray(tokens) && tokens.length > 0) {
      set.add(crypto.createHash('sha1').update(tokens.join(' ')).digest('hex').slice(0, 12));
    }
    return set;
  }
  for (let i = 0; i <= tokens.length - k; i++) {
    const gram = tokens.slice(i, i + k).join(' ');
    set.add(crypto.createHash('sha1').update(gram).digest('hex').slice(0, 12));
  }
  return set;
}

function setSimilarity(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return { jaccard: 0, containmentA: 0, matched: 0 };
  let inter = 0;
  for (const h of setA) {
    if (setB.has(h)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return {
    jaccard: union > 0 ? Number((inter / union).toFixed(3)) : 0,
    containmentA: Number((inter / setA.size).toFixed(3)),
    matched: inter,
  };
}

/**
 * Compare two source files for both raw lexical similarity and variable-agnostic structural similarity.
 */
export function compareCodeFiles(codeA, codeB, { nameA = 'fileA', nameB = 'fileB', k = 7 } = {}) {
  const normA = normalizeCodeStructure(codeA);
  const normB = normalizeCodeStructure(codeB);

  const structA = shingleFingerprints(normA.structuralTokens, k);
  const structB = shingleFingerprints(normB.structuralTokens, k);
  const rawA = shingleFingerprints(normA.rawTokens, k);
  const rawB = shingleFingerprints(normB.rawTokens, k);

  const structSim = setSimilarity(structA, structB);
  const rawSim = setSimilarity(rawA, rawB);

  const renamedCloneSignal =
    structSim.jaccard >= 0.65 && (structSim.jaccard - rawSim.jaccard) >= 0.18;

  return {
    file_a: nameA,
    file_b: nameB,
    structural_similarity: structSim.jaccard,
    containment_a_in_b: structSim.containmentA,
    raw_token_similarity: rawSim.jaccard,
    renamed_clone_signal: renamedCloneSignal,
    matched_shingles: structSim.matched,
    token_count_a: normA.structuralTokens.length,
    token_count_b: normB.structuralTokens.length,
    functions_a: extractFunctionSignatures(codeA),
    functions_b: extractFunctionSignatures(codeB),
  };
}

/**
 * Compare two sets of source files (`[{ path, content }]`) from two repositories.
 * Pairs by matching basename first, then best structural match across remaining files.
 */
export function compareFileSets(filesA = [], filesB = []) {
  const pairs = [];
  const usedB = new Set();

  for (const a of filesA) {
    if (!a?.content) continue;
    let best = null;
    let bestIdx = -1;
    const baseA = a.path.split('/').pop().toLowerCase();

    for (let j = 0; j < filesB.length; j++) {
      if (usedB.has(j) || !filesB[j]?.content) continue;
      const b = filesB[j];
      const baseB = b.path.split('/').pop().toLowerCase();
      const cmp = compareCodeFiles(a.content, b.content, { nameA: a.path, nameB: b.path });
      const score = cmp.structural_similarity + (baseA === baseB ? 0.15 : 0);
      if (!best || score > best._score) {
        best = { ...cmp, _score: score };
        bestIdx = j;
      }
    }

    if (best && bestIdx !== -1) {
      usedB.add(bestIdx);
      const { _score, ...clean } = best;
      pairs.push(clean);
    }
  }

  pairs.sort((a, b) => b.structural_similarity - a.structural_similarity);
  const avgStruct = pairs.length > 0
    ? Number((pairs.reduce((s, p) => s + p.structural_similarity, 0) / pairs.length).toFixed(3))
    : 0;
  const suspectedRenamedClones = pairs.filter((p) => p.renamed_clone_signal);

  return {
    compared_file_pairs: pairs.length,
    overall_structural_similarity: avgStruct,
    suspected_renamed_clone_count: suspectedRenamedClones.length,
    suspected_renamed_clones: suspectedRenamedClones.map((p) => ({
      file_a: p.file_a,
      file_b: p.file_b,
      structural_similarity: p.structural_similarity,
      raw_token_similarity: p.raw_token_similarity,
    })),
    file_pairs: pairs.slice(0, 10),
  };
}
