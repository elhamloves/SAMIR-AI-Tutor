// The model writes light Markdown: **bold**, *italic*, and bullet lines. The bubble used to
// print it as it arrived, so a student saw asterisks around the labels. This renders the few
// forms the model actually uses, and drops any asterisk left over, so no raw Markdown reaches
// the screen.
import React from 'react';

const INLINE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_)/g;

function inline(text, keyBase) {
  const parts = String(text).split(INLINE);
  return parts.map((piece, i) => {
    if (!piece) return null;
    const key = `${keyBase}-${i}`;
    if (/^\*\*[^*\n]+\*\*$/.test(piece) || /^__[^_\n]+__$/.test(piece)) {
      return <strong key={key}>{piece.slice(2, -2)}</strong>;
    }
    if (/^\*[^*\n]+\*$/.test(piece) || /^_[^_\n]+_$/.test(piece)) {
      return <em key={key}>{piece.slice(1, -1)}</em>;
    }
    return <React.Fragment key={key}>{piece.replace(/\*/g, '')}</React.Fragment>;
  });
}

export function renderRich(text) {
  const lines = String(text == null ? '' : text).split('\n');
  return lines.map((line, i) => {
    const bullet = line.match(/^\s*[*\-•]\s+(.*)$/);
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (bullet) {
      return (
        <div key={i} className="flex gap-2">
          <span aria-hidden="true">•</span>
          <span>{inline(bullet[1], i)}</span>
        </div>
      );
    }
    if (numbered) {
      return (
        <div key={i} className="flex gap-2">
          <span aria-hidden="true">{numbered[1]}.</span>
          <span>{inline(numbered[2], i)}</span>
        </div>
      );
    }
    return <div key={i}>{line === '' ? '\u00A0' : inline(line, i)}</div>;
  });
}
