import DOMPurify from 'dompurify';
import MarkdownIt from 'markdown-it';
import taskLists from 'markdown-it-task-lists';

/**
 * Single shared Markdown renderer (HU-016). The composer preview, the note
 * cards and the project description all go through this one instance so the
 * rendered result can never diverge between views.
 *
 * Pipeline: markdown-it (GFM-ish: tables, strikethrough, task lists, linkify)
 * → DOMPurify. Only Markdown is ever persisted; the HTML produced here is
 * transient and always sanitized before it reaches the DOM.
 */
const renderer = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
});

renderer.use(taskLists, { enabled: true, label: true });

// Every rendered link opens in a new tab without leaking the opener window.
const defaultLinkOpen =
  renderer.renderer.rules['link_open'] ??
  ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options));

renderer.renderer.rules['link_open'] = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  token.attrSet('target', '_blank');
  token.attrSet('rel', 'noopener noreferrer');
  return defaultLinkOpen(tokens, idx, options, env, self);
};

const PURIFY_CONFIG: Record<string, unknown> = {
  ADD_ATTR: ['target', 'rel', 'checked', 'disabled'],
  FORBID_TAGS: ['style'],
  FORBID_ATTR: ['style'],
};

/** Renders Markdown to sanitized HTML. Never persist the result. */
export function renderMarkdown(markdown: string): string {
  const html = renderer.render(markdown ?? '');
  return DOMPurify.sanitize(html, PURIFY_CONFIG) as string;
}

/**
 * Line pattern for a GFM task item: a list marker followed by `[ ]` or `[x]`.
 * Matched against every line so the nth checkbox in the rendered view maps to
 * the nth task item in the source Markdown (HU-016 interactive checklists).
 */
const TASK_ITEM_PATTERN = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/;

/** Number of task-list checkboxes a Markdown source renders. */
export function countTaskItems(markdown: string): number {
  let count = 0;
  for (const line of (markdown ?? '').split('\n')) {
    if (TASK_ITEM_PATTERN.test(line)) {
      count++;
    }
  }
  return count;
}

/** Flips the nth `[ ]`/`[x]` of a Markdown source. Returns null if out of range. */
export function toggleTaskItem(markdown: string, index: number): string | null {
  let seen = 0;
  const lines = (markdown ?? '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!TASK_ITEM_PATTERN.test(lines[i])) {
      continue;
    }
    if (seen === index) {
      lines[i] = lines[i].replace(TASK_ITEM_PATTERN, (_line, head, mark, tail) =>
        `${head}${mark === ' ' ? 'x' : ' '}${tail}`,
      );
      return lines.join('\n');
    }
    seen++;
  }
  return null;
}
