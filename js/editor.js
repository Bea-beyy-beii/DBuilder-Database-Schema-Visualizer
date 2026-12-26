// The SQL editor: colors the code and indents new lines. The colored copy sits right behind the textarea.
import { element } from './ui.js';

const words = text => new Set(text.split(' '));
const KEYWORDS = words('ACTION ADD ALL ALTER AND ANY AS ASC AUTO_INCREMENT AUTOINCREMENT BEFORE BEGIN BETWEEN BY CASCADE CASE CHECK COLUMN COMMIT CONFLICT CONSTRAINT CREATE CROSS CURRENT_DATE CURRENT_TIMESTAMP DATABASE DEFAULT DELETE DESC DESCRIBE DISTINCT DO DROP EACH ELSE END EXCEPT EXISTS EXPLAIN FOR FOREIGN FROM FULL FUNCTION GENERATED GRANT GROUP HAVING IDENTITY IF IN INDEX INNER INSERT INTERSECT INTO IS JOIN KEY LANGUAGE LEFT LIKE LIMIT MODIFY NATURAL NO NOT NULL OF OFFSET ON OR ORDER OUTER POLICY PRAGMA PRIMARY REFERENCES RENAME REPLACE RESTRICT RETURNING RETURNS RIGHT ROLLBACK ROW ROWS SELECT SET SHOW TABLE THEN TO TRANSACTION TRIGGER TRUNCATE UNION UNIQUE UPDATE USE USING VALUES VIEW WHEN WHERE WITH TRUE FALSE');
const TYPES = words('BIGINT BIGSERIAL BINARY BIT BLOB BOOL BOOLEAN BYTEA CHAR CHARACTER DATE DATETIME DECIMAL DOUBLE ENUM FLOAT INT INTEGER INTERVAL JSON JSONB LONGTEXT MEDIUMINT MEDIUMTEXT NUMERIC PRECISION REAL SERIAL SMALLINT SMALLSERIAL TEXT TIME TIMESTAMP TIMESTAMPTZ TINYINT TYPE UNSIGNED UUID VARCHAR VARYING YEAR');
const FUNCTIONS = words('ABS AVG CAST COALESCE CONCAT COUNT GREATEST LEAST LENGTH LOWER MAX MIN NOW NULLIF ROUND SUBSTR SUBSTRING SUM TRIM UPPER');

// Splits SQL into [kind, text] pieces. Joined together, they are exactly the original text.
const PIECES = /(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^']|'')*(?:'|$))|("[^"\n]*"?|`[^`\n]*`?)|(\$\w*\$)|(\d+(?:\.\d+)?)|([\p{L}_][\p{L}\p{N}_]*)|(\s+)|([\s\S])/gu;
export function readSql(sql) {
  return [...sql.matchAll(PIECES)].map(([text, comment, string, name, dollar, number, word, space]) => {
    const upper = word?.toUpperCase();
    const kind = comment ? 'comment' : string ? 'string' : name ? 'name' : dollar ? 'dollar' : number ? 'number' : space ? 'space'
      : KEYWORDS.has(upper) ? 'keyword' : TYPES.has(upper) ? 'type' : FUNCTIONS.has(upper) ? 'function' : word ? 'word' : 'mark';
    return [kind, text];
  });
}

// How many spaces the line after "before" should start with
export function nextIndent(before) {
  const lineStart = before.lastIndexOf('\n') + 1;
  const line = before.slice(lineStart), current = line.match(/^[ \t]*/)[0].length;
  let at = 0, depth = 0, lineDepth = 0, leading = true;
  let start = null;                    // where the unfinished command begins
  let body = null;                     // inside a $$ function body $$, where ; does not end the command
  for (const [kind, text] of readSql(before)) {
    if ((kind === 'string' || kind === 'comment') && at < lineStart && at + text.length > lineStart) return current;   // text over several lines
    const code = kind !== 'space' && kind !== 'comment';
    if (code) start ??= at;
    if (kind === 'dollar') body = body === text ? null : body ?? text;
    if (text === '(') depth++;
    if (text === ')') depth = Math.max(0, depth - 1);
    if (text === ';' && !body) { start = null; depth = 0; }
    // A line that begins with ) is already moved back, so that ) doesn't count
    if (at < lineStart || (leading && text === ')')) lineDepth = depth;
    else if (code) leading = false;
    at += text.length;
  }
  if (start === null) return 0;                                      // the command is finished
  if (depth === lineDepth && !depth && start >= lineStart) return current + 2;     // its first line
  return Math.max(0, current + (depth - lineDepth) * 2);
}

export class SqlEditor {
  constructor(input, colors) {
    Object.assign(this, { input, colors });
    input.addEventListener('input', () => this.paint());
    input.addEventListener('scroll', () => this.follow());
    input.addEventListener('keydown', e => this.key(e));
    this.paint();
  }
  paint() {
    this.colors.replaceChildren(...readSql(this.input.value).map(([kind, text]) =>
      kind === 'space' || kind === 'word' || kind === 'mark' ? text : element('span', 'sql-' + kind, text)), '\n');
    this.follow();
  }
  follow() { this.colors.scrollTop = this.input.scrollTop; }
  key(e) {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const { value, selectionStart: from, selectionEnd: to } = this.input;
    const before = value.slice(0, from);
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const indent = nextIndent(before);
      this.type('\n' + ' '.repeat(indent));
      if (before.endsWith('(') && value[to] === ')') {               // give the ) a line of its own
        const caret = this.input.selectionStart;
        this.type('\n' + ' '.repeat(Math.max(0, indent - 2)));
        this.input.setSelectionRange(caret, caret);
      }
    } else if (e.key === ')' && from === to && /(^|\n) {2,}$/.test(before)) {     // move a closing ) back
      e.preventDefault();
      this.input.setSelectionRange(from - 2, from);
      this.type(')');
    }
  }
  // Types like a person would, so Ctrl + Z still works
  type(text) {
    if (!document.execCommand('insertText', false, text)) {
      this.input.setRangeText(text, this.input.selectionStart, this.input.selectionEnd, 'end');
      this.paint();
    }
  }
}
