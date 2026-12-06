import {
  countTaskItems,
  renderMarkdown,
  toggleTaskItem,
} from './markdown-renderer';

describe('markdown-renderer (HU-016)', () => {
  describe('renderMarkdown', () => {
    it('renders GFM tables', () => {
      const html = renderMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 |');
      expect(html).toContain('<table>');
      expect(html).toContain('<th>a</th>');
      expect(html).toContain('<td>2</td>');
    });

    it('renders links with target=_blank and rel=noopener', () => {
      const html = renderMarkdown('[docs](https://example.com)');
      expect(html).toContain('href="https://example.com"');
      expect(html).toContain('target="_blank"');
      expect(html).toContain('rel="noopener noreferrer"');
    });

    it('autolinks bare URLs with the same protections', () => {
      const html = renderMarkdown('see https://example.com now');
      expect(html).toContain('target="_blank"');
      expect(html).toContain('rel="noopener noreferrer"');
    });

    it('renders ordered and nested lists', () => {
      const html = renderMarkdown('1. one\n2. two\n    - nested');
      expect(html).toContain('<ol>');
      expect(html).toContain('<ul>');
    });

    it('renders inline and block code with a language', () => {
      const html = renderMarkdown('`x = 1` and:\n\n```ts\nconst y = 2;\n```');
      expect(html).toContain('<code>x = 1</code>');
      expect(html).toContain('<pre>');
    });

    it('renders quotes, strikethrough, headings and separators', () => {
      const html = renderMarkdown('# H1\n\n~~gone~~\n\n> quoted\n\n---');
      expect(html).toContain('<h1>');
      expect(html).toContain('<s>gone</s>');
      expect(html).toContain('<blockquote>');
      expect(html).toContain('<hr>');
    });

    it('keeps emojis as plain text', () => {
      expect(renderMarkdown('ship it 🚀 ✅')).toContain('ship it 🚀 ✅');
    });

    it('renders interactive (not disabled) task-list checkboxes', () => {
      const html = renderMarkdown('- [ ] todo\n- [x] done');
      expect((html.match(/task-list-item-checkbox/g) ?? []).length).toBe(2);
      expect(html).not.toContain('disabled');
      expect(html).toMatch(/checked/);
    });

    it('shows invalid constructs as literal text without breaking layout', () => {
      const html = renderMarkdown('a | b | c\n-no table here');
      expect(html).not.toContain('<table>');
      expect(html).toContain('|');
    });

    it('strips XSS payloads', () => {
      const html = renderMarkdown('<img src=x onerror=alert(1)>hello<script>alert(2)</script>');
      expect(html).not.toContain('<script');
      expect(html).not.toContain('<img');
      // Raw HTML is escaped to harmless literal text.
      expect(html).toContain('&lt;img');

      const link = renderMarkdown('[x](javascript:alert(1))');
      // markdown-it refuses javascript: URLs; the text stays literal, no <a>.
      expect(link).not.toContain('<a ');
    });

    it('never allows raw HTML through (html: false)', () => {
      const html = renderMarkdown('<div onclick="x()">raw</div>');
      expect(html).not.toContain('<div');
    });
  });

  describe('toggleTaskItem', () => {
    it('checks an unchecked item', () => {
      const md = '- [ ] first\n- [ ] second';
      expect(toggleTaskItem(md, 0)).toBe('- [x] first\n- [ ] second');
    });

    it('unchecks a checked item', () => {
      const md = '- [x] only';
      expect(toggleTaskItem(md, 0)).toBe('- [ ] only');
    });

    it('handles ordered and nested task items in order', () => {
      const md = '1. [ ] a\n    - [ ] b\n2. [ ] c';
      expect(toggleTaskItem(md, 1)).toBe('1. [ ] a\n    - [x] b\n2. [ ] c');
      expect(toggleTaskItem(md, 2)).toBe('1. [ ] a\n    - [ ] b\n2. [x] c');
    });

    it('normalizes uppercase X back to a blank on untoggle', () => {
      expect(toggleTaskItem('- [X] a', 0)).toBe('- [ ] a');
    });

    it('ignores non-task list lines', () => {
      expect(toggleTaskItem('- plain item\n- another', 0)).toBeNull();
    });

    it('returns null when the index is out of range', () => {
      expect(toggleTaskItem('- [ ] a', 1)).toBeNull();
    });

    it('round-trips through renderMarkdown checkbox count', () => {
      const md = '- [ ] a\n1. [x] b\n    - [ ] c';
      expect(countTaskItems(md)).toBe(3);
      const toggled = toggleTaskItem(md, 2)!;
      expect(countTaskItems(toggled)).toBe(3);
      const html = renderMarkdown(toggled);
      // Bullet task items render as interactive checkboxes (ordered-list task
      // items are still toggled at source level).
      expect((html.match(/task-list-item-checkbox/g) ?? []).length).toBe(3);
    });
  });

  describe('countTaskItems', () => {
    it('counts zero for plain text', () => {
      expect(countTaskItems('no tasks here\njust text')).toBe(0);
    });
  });

  describe('plain text compatibility', () => {
    it('renders legacy plain-text notes as a paragraph (zero migration)', () => {
      const html = renderMarkdown('Simple old note with <angles> & amps');
      expect(html).toContain('<p>');
      expect(html).toContain('&lt;angles&gt;');
    });
  });
});
