// 剪藏 HTML 解析与转 Markdown（纯计算，可在主线程回退或在 worker_threads 中执行以避免阻塞 UI）

// 常见站点的正文容器：Readability 在这些站点上容易丢内容，优先按选择器截取
const SITE_RULES = [
  { host: /(^|\.)mp\.weixin\.qq\.com$/, content: '#js_content', title: '#activity-name', byline: '#js_name' },
  { host: /(^|\.)zhihu\.com$/, content: '.Post-RichText, .RichContent-inner, .RichText', title: '.Post-Title, .QuestionHeader-title' },
  { host: /(^|\.)juejin\.cn$/, content: '.article-content', title: '.article-title' },
  { host: /(^|\.)sspai\.com$/, content: '.article-body, .content', title: '.title' },
];

const loadParsers = () => ({
  parseHTML: require('linkedom').parseHTML,
  Readability: require('@mozilla/readability').Readability,
  TurndownService: require('turndown'),
  gfm: require('turndown-plugin-gfm').gfm,
});

let cachedTurndown = null;
const getTurndown = () => {
  if (!cachedTurndown) {
    const { TurndownService, gfm } = loadParsers();
    const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' });
    turndown.use(gfm);
    cachedTurndown = turndown;
  }
  return cachedTurndown;
};

const parseHtml = (html, pageUrl) => {
  const { parseHTML, Readability } = loadParsers();
  const { document } = parseHTML(html);
  const meta = (selector) => document.querySelector(selector)?.getAttribute('content')?.trim() || '';
  const host = (() => { try { return new URL(pageUrl).hostname; } catch { return ''; } })();

  // 懒加载图片：把 data-src 等提升为 src，否则转换后图片为空
  document.querySelectorAll('img').forEach((img) => {
    const lazy = img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('data-actualsrc') || img.getAttribute('data-lazy-src');
    if (lazy && (!img.getAttribute('src') || /^data:/.test(img.getAttribute('src')))) img.setAttribute('src', lazy);
  });

  const base = {
    title: meta('meta[property="og:title"]') || document.querySelector('title')?.textContent?.trim() || '',
    siteName: meta('meta[property="og:site_name"]') || host,
    excerpt: meta('meta[property="og:description"]') || meta('meta[name="description"]'),
    cover: meta('meta[property="og:image"]'),
    byline: meta('meta[name="author"]'),
  };

  const rule = SITE_RULES.find((item) => item.host.test(host));
  if (rule) {
    const node = document.querySelector(rule.content);
    if (node && node.textContent.trim().length > 50) {
      return {
        ...base,
        title: (rule.title && document.querySelector(rule.title)?.textContent?.trim()) || base.title,
        byline: (rule.byline && document.querySelector(rule.byline)?.textContent?.trim()) || base.byline,
        contentHtml: node.innerHTML,
      };
    }
  }

  const article = new Readability(document, { charThreshold: 200 }).parse();
  if (!article || !article.content || (article.textContent || '').trim().length < 50) {
    const err: Error & { code?: string } = new Error('没有识别到正文，可以改用浏览器扩展剪藏，或保存为书签');
    err.code = 'NO_CONTENT';
    throw err;
  }
  return {
    ...base,
    title: article.title || base.title,
    byline: article.byline || base.byline,
    siteName: article.siteName || base.siteName,
    excerpt: base.excerpt || article.excerpt || '',
    contentHtml: article.content,
  };
};

const htmlToMarkdown = (contentHtml, pageUrl) => {
  const { parseHTML } = loadParsers();
  // 相对链接转绝对链接
  const { document } = parseHTML(`<!doctype html><html><body><div id="root">${contentHtml}</div></body></html>`);
  const root = document.getElementById('root');
  root.querySelectorAll('img[src]').forEach((img) => {
    try { img.setAttribute('src', new URL(img.getAttribute('src'), pageUrl).toString()); } catch {}
  });
  root.querySelectorAll('a[href]').forEach((a) => {
    try { a.setAttribute('href', new URL(a.getAttribute('href'), pageUrl).toString()); } catch {}
  });
  root.querySelectorAll('script, style, noscript, iframe, form, button, svg').forEach((node) => node.remove());

  return getTurndown().turndown(root.innerHTML).replace(/\n{3,}/g, '\n\n').trim();
};

const parseBookmark = (html, pageUrl) => {
  const parsed = (() => { try { return parseHtml(html, pageUrl); } catch { return null; } })();
  const { parseHTML } = loadParsers();
  const { document } = parseHTML(html);
  const meta = (selector) => document.querySelector(selector)?.getAttribute('content')?.trim() || '';
  return {
    title: parsed?.title || meta('meta[property="og:title"]') || document.querySelector('title')?.textContent?.trim(),
    siteName: parsed?.siteName || meta('meta[property="og:site_name"]'),
    excerpt: parsed?.excerpt || meta('meta[name="description"]'),
    cover: parsed?.cover || meta('meta[property="og:image"]'),
  };
};

const runClipHtmlTask = ({ mode, html, url }) => {
  if (mode === 'htmlToMarkdown') return htmlToMarkdown(html, url);
  if (mode === 'bookmark') return parseBookmark(html, url);
  const parsed = parseHtml(html, url);
  return {
    title: parsed.title,
    siteName: parsed.siteName,
    byline: parsed.byline,
    excerpt: parsed.excerpt,
    cover: parsed.cover,
    markdown: htmlToMarkdown(parsed.contentHtml, url),
  };
};

export = { parseHtml, htmlToMarkdown, parseBookmark, runClipHtmlTask };
