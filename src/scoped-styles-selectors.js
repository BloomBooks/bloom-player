/*
 * Copyright 2017 Google Inc. All rights reserved.
 *
 * Licensed under the Apache License, Version 2.0 (the "License"); you may not
 * use this file except in compliance with the License. You may obtain a copy of
 * the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS, WITHOUT
 * WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the
 * License for the specific language governing permissions and limitations under
 * the License.
 */

/**
 * @fileoverview Pure selector-rewriting logic for the `<style scoped>` polyfill.
 *
 * This was extracted from scoped-styles-polyfill.js so it can be unit-tested
 * directly (see scoped-styles-polyfill.test.ts) rather than against a duplicated
 * copy that could silently drift from what actually ships. These functions are
 * pure string transforms and touch no DOM, so they import cleanly into tests.
 */

// This matches any valid `[foo="bar"]` block, with either quote style. The regex explicitly
// handles quoted content to allow \" or \' in string parts (e.g. `[foo="b\"ar"]`) and
// allows ] inside quoted values (e.g. `[attr="a]b"]`).
//
// FIX: The original regex had a greedy `.*` after quoted values that could match across
// multiple attribute selectors, breaking comma-separated lists. Now we explicitly match:
// 1. Unquoted content (no brackets or quotes)
// 2. Quoted strings (allowing ] and escaped quotes inside)
// 3. Repeat as needed
// 4. Final unquoted content (no brackets)
// This ensures we stop at the ] of THIS attribute only, not consume across commas.
const attrRe = /^\[(?:[^"'\[\]]*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'))*[^"'\[\]]*\]/;
const walkSelectorRe = /([([,]|:scope\b)/;  // "interesting" setups
const scopeRe = /^:scope\b/;

// String.prototype.trimStart is missing from Chrome 54, the oldest browser bloom-player
// supports (see "Browser support" in AGENTS.md).
function trimStart(s) {
  return s.replace(/^\s+/, '');
}

// In bloom-player the book's own <html> and <body> are not in the document: the element that
// holds the scoped <style> stands in for <html>, and its child div.bloomPlayer-page, which gets
// the book body's classes and attributes, stands in for <body>. So a selector that starts with
// html or body names those instead of looking for an html or body inside the scoped element,
// which would match nothing and drop rules such as Bloom 5's `body { font-size: 10pt }`.
// Each rewrite keeps the specificity that the book's rule has in the book, plus the prefix's,
// so the book's rules still win over each other as they do in Bloom: html stays worth a type
// through `:not(_)` (`_` names no element), and body is named as the scoped element's child div
// (div.bloomPlayer-page is its only child div) rather than by its class.
const htmlStandIn = ':not(_)';
const bodyStandIn = 'div';
const typeRe = /^(html|body)(?![\w-])/i;

/**
 * Splits off the selector's first compound selector (up to a combinator outside brackets
 * and parentheses).
 *
 * @param {string} selector
 * @return {{compound: string, rest: string}}
 */
function splitFirstCompound(selector) {
  let depth = 0;
  for (let i = 0; i < selector.length; ++i) {
    const char = selector[i];
    if (char === '(' || char === '[') {
      ++depth;
    } else if (char === ')' || char === ']') {
      --depth;
    } else if (!depth && (char === ' ' || char === '>' || char === '~' || char === '+')) {
      return {compound: selector.substring(0, i), rest: selector.substr(i).replace(/^[\s>]+/, '')};
    }
  }
  return {compound: selector, rest: ''};
}

/**
 * @param {string} compound
 * @return {string} 'html' or 'body' if the compound starts with that type, otherwise ''
 */
function typeOf(compound) {
  const match = typeRe.exec(compound);
  return match ? match[1].toLowerCase() : '';
}

/**
 * Scopes one selector (no commas) under the prefix.
 *
 * @param {string} selector
 * @param {string} prefix
 * @return {string}
 */
function scopeUnder(selector, prefix) {
  selector = trimStart(selector);
  if (!typeRe.test(selector)) {
    return `${prefix} ${selector}`;
  }
  let scoped = prefix;
  let first = splitFirstCompound(selector);
  // `html ~ x` or `html + x` would name the scoped element's siblings, outside the scope; these
  // stay under the prefix, where they match nothing, as html's siblings do in a book.
  if (typeOf(first.compound) === 'html' && !/^[~+]/.test(first.rest)) {
    scoped = prefix + htmlStandIn + first.compound.replace(typeRe, '');
    selector = first.rest;
    first = splitFirstCompound(selector);
  }
  if (typeOf(first.compound) === 'body') {
    scoped = `${scoped} > ${bodyStandIn}${first.compound.replace(typeRe, '')}`;
    selector = first.rest;
  }
  return selector ? `${scoped} ${selector}` : scoped;
}

/**
 * Consumes a single selector from candidate selector text, which may contain many.
 *
 * @param {string} raw selector text
 * @param {string} prefix to apply
 * @return {?{selector: string, rest: string}}
 */
export function consumeSelector(raw, prefix) {
  const startPos = raw.search(/\S/);  // find where actual selector starts (skip leading whitespace)
  let i = raw.search(walkSelectorRe);
  if (i === -1) {
    // found literally nothing interesting, success
    return {
      selector: scopeUnder(raw, prefix),
      rest: '',
    };
  } else if (raw[i] === ',') {
    // found comma without anything interesting, yield rest
    // Extract from startPos to exclude leading whitespace
    const selectorPart = startPos >= 0 && startPos < i ? raw.substring(startPos, i) : raw.substr(0, i);
    return {
      selector: scopeUnder(selectorPart, prefix),
      rest: trimStart(raw.substr(i + 1)),
    }
  }

  let leftmost = true;   // whether we're past a descendant or similar selector
  let scope = false;     // whether :scope has been found + replaced
  i = startPos;

  let depth = 0;
outer:
  for (; i < raw.length; ++i) {
    const char = raw[i];
    switch (char) {
      case '[':
        const match = attrRe.exec(raw.substr(i));
        i += (match ? match[0].length : 1) - 1;  // we add 1 every loop
        continue;

      case '(':
        ++depth;
        continue;

      case ':':
        if (!leftmost) {
          continue;  // doesn't matter if :scope is here, it'll always be ignored
        } else if (!scopeRe.test(raw.substr(i))) {
          continue;  // not ':scope', ignore
        } else if (depth) {
          return null;
        }

        // Replace ':scope' with our prefix. This can happen many times; ':scope:scope' is valid.
        // It will never apply to a descendant selector (e.g., ".foo :scope") as this is ignored
        // by browsers anyway (invalid).
        raw = raw.substring(0, i) + prefix + raw.substr(i + 6);
        i += prefix.length;
        scope = true;
        --i;  // we'd skip over next character otherwise
        continue;  // run loop again

      case ')':
        if (depth) {
          --depth;
        }
        continue;
    }
    if (depth) {
      continue;
    }

    switch (char) {
      case ',':
        break outer;

      case ' ':
      case '>':
      case '~':
      case '+':
        if (!leftmost) {
          continue;
        }
        leftmost = false;
    }
  }

  const selector = scope ? raw.substring(startPos, i) : scopeUnder(raw.substring(startPos, i), prefix);
  return {selector, rest: trimStart(raw.substr(i + 1))};
}

/**
 * Rewrites a full (possibly comma-separated) selector list to be scoped under prefix.
 *
 * @param {string} selectorText the full selector text of a CSS rule
 * @param {string} prefix to apply
 * @return {string}
 */
export function updateSelectorText(selectorText, prefix) {
  const found = [];

  while (selectorText) {
    const consumed = consumeSelector(selectorText, prefix);
    if (consumed === null) {
      return ':not(*)';
    }
    found.push(consumed.selector);
    selectorText = consumed.rest;
  }

  return found.join(', ');
}
