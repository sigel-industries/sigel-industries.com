#!/usr/bin/env python3
"""Static site build for sigel-industries.com.

src/pages/**/*.html  YAML front matter + Jinja blocks (extends base.html)
src/templates/       shared layout and partials (header, footer, order modal, ...)
src/i18n/<lang>.yaml UI strings shared by templates and script.js (rendered into #siteData)
static/              copied verbatim (css, js, fonts, images, pdf, CNAME)

Output: _site/ (deployed by .github/workflows/pages.yml). The build fails on broken
internal links, missing hreflang targets or unknown front matter keys.
"""
import datetime
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path
from xml.sax.saxutils import escape

import rcssmin
import rjsmin
import yaml
from jinja2 import Environment, FileSystemLoader, StrictUndefined

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'src'
OUT = ROOT / '_site'
FRONT_MATTER_KEYS = {
    'url', 'lang', 'title', 'description', 'robots', 'alternates', 'og_type', 'og_title',
    'og_description', 'og_image_alt', 'twitter_title', 'twitter_description', 'hero_preload',
}


H2_RE = re.compile(r'<h2>(.*?)</h2>', re.S)
FAQ_RE = re.compile(r'<details>\s*<summary>(.*?)</summary>(.*?)</details>', re.S)
TAG_RE = re.compile(r'<[^>]+>')


def faq_schema(html):
    """FAQPage JSON-LD from the visible FAQ (details inside .faq-list), so the schema can never drift from the page."""
    start = html.find('class="faq-list')
    if start == -1:
        return html
    text = lambda frag: re.sub(r'\s+', ' ', TAG_RE.sub(' ', frag)).replace(' +', '').strip()
    items = [{'@type': 'Question', 'name': text(q), 'acceptedAnswer': {'@type': 'Answer', 'text': text(a)}}
             for q, a in FAQ_RE.findall(html[start:])]
    if not items:
        return html
    data = json.dumps({'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': items}, ensure_ascii=False)
    return html.replace('</head>', f'<script type="application/ld+json">{data}</script>\n</head>', 1)


def slugify(text):
    """ASCII anchor id from heading text (diacritics stripped)."""
    import unicodedata
    plain = re.sub(r'&[a-z]+;|&#\d+;', ' ', re.sub(r'<[^>]+>', '', text))
    plain = unicodedata.normalize('NFKD', plain).encode('ascii', 'ignore').decode()
    slug = re.sub(r'[^a-z0-9]+', '-', plain.lower()).strip('-') or 'sekce'
    return slug if slug[0].isalpha() else f's-{slug}'  # valid as a CSS selector too


def heading_ids(html):
    """Give every <h2> an id so the table of contents can link to it."""
    return H2_RE.sub(lambda m: f'<h2 id="{slugify(m.group(1))}">{m.group(1)}</h2>', str(html))


def toc_entries(html):
    """[(id, text)] for the <h2> headings of a guide body."""
    return [(slugify(h), re.sub(r'<[^>]+>', '', h).strip()) for h in H2_RE.findall(str(html))]


def reading_minutes(html):
    words = len(re.sub(r'<[^>]+>', ' ', str(html)).split())
    return max(1, round(words / 200))


def load_yaml(path):
    return yaml.safe_load(path.read_text(encoding='utf-8'))


def split_front_matter(path):
    text = path.read_text(encoding='utf-8')
    m = re.match(r'---\n(.*?)\n---\n(.*)', text, re.S)
    if not m:
        raise SystemExit(f'{path}: missing front matter')
    meta = yaml.safe_load(m.group(1))
    unknown = set(meta) - FRONT_MATTER_KEYS
    if unknown:
        raise SystemExit(f'{path}: unknown front matter keys {sorted(unknown)}')
    for key in ('url', 'lang', 'title', 'description'):
        if not meta.get(key):
            raise SystemExit(f'{path}: front matter needs "{key}"')
    return meta, m.group(2)


def out_path(url):
    rel = url.lstrip('/')
    return OUT / (rel + 'index.html' if rel == '' or rel.endswith('/') else rel)


def main():
    site = load_yaml(SRC / 'site.yaml')
    i18n = {lang: load_yaml(SRC / 'i18n' / f'{lang}.yaml') for lang in site['langs']}

    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(ROOT / 'static', OUT)
    # Ship minified CSS/JS; sources in static/ stay readable.
    for name, minify in (('style.css', rcssmin.cssmin), ('script.js', rjsmin.jsmin)):
        path = OUT / name
        path.write_text(minify(path.read_text(encoding='utf-8')), encoding='utf-8')

    def asset(path):
        digest = hashlib.sha256((OUT / path.lstrip('/')).read_bytes()).hexdigest()[:10]
        return f'{path}?v={digest}'

    env = Environment(loader=FileSystemLoader(SRC / 'templates'), undefined=StrictUndefined,
                      autoescape=False, keep_trailing_newline=True)
    def inline_css(path):
        # Inlined so @font-face rules need no extra render-blocking request; font URLs get absolute, versioned paths.
        css = (OUT / path.lstrip('/')).read_text(encoding='utf-8')
        base = path.rsplit('/', 1)[0]
        return re.sub(r"url\(\./([^)]+)\)", lambda m: f"url({asset(base + '/' + m.group(1))})", css)

    env.globals.update(site=site, i18n=i18n, asset=asset, inline_css=inline_css, year=datetime.date.today().year)
    env.filters.update(heading_ids=heading_ids, toc_entries=toc_entries, reading_minutes=reading_minutes)

    pages = []
    for path in sorted((SRC / 'pages').rglob('*.html')):
        meta, body = split_front_matter(path)
        pages.append((path, meta, body))
    urls = {meta['url'] for _, meta, _ in pages}

    for path, meta, body in pages:
        lang = meta['lang']
        for alt in (meta.get('alternates') or {}).values():
            if alt not in urls:
                raise SystemExit(f'{path}: alternate {alt} is not a built page')
        t = i18n[lang]
        client = {
            'lang': lang,
            'gaId': site['ga_id'],
            'endpoint': site['order_endpoint'],
            'email': site['email'],
            'order': t['order'],
            'modalDefaults': t['chrome']['modal'],
            'contactTopics': t['contact']['topics'],
            'langOffer': {code: i18n[code]['chrome']['lang_offer'] for code in site['langs']},
            'linkedinPartnerId': site.get('linkedin_partner_id') or '',
            'metaPixelId': site.get('meta_pixel_id') or '',
        }
        if 'report-tab' in body:
            client['report'] = t['report']
        if 'data-modal-target' in body:
            client['modal'] = t['modal']
        page = {key: meta.get(key) for key in FRONT_MATTER_KEYS}
        html = faq_schema(env.from_string(body).render(page=page, lang=lang, t=t, client_data=client))
        dest = out_path(meta['url'])
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(html, encoding='utf-8')

    lastmods = write_sitemap(site, pages)
    add_article_schema(site, pages, lastmods)
    check_links()
    print(f'built {len(pages)} pages -> {OUT.relative_to(ROOT)}')


MAIN_RE = re.compile(r'<main\b.*?</main>', re.S)


def load_seo_state():
    """Previous deploy's {url: {hash, lastmod}}: from SEO_STATE_URL (the live site, in CI) or nothing."""
    import os
    import urllib.request
    src = os.environ.get('SEO_STATE_URL')
    if not src:
        return {}
    try:
        with urllib.request.urlopen(src, timeout=15) as r:
            return json.loads(r.read().decode('utf-8'))
    except Exception as exc:  # first deploy or site down: every page counts as changed
        print(f'seo state unavailable ({exc}); all pages treated as changed', file=sys.stderr)
        return {}


def write_sitemap(site, pages):
    """Sitemap with honest lastmod (the day a page's main content last changed) and the list of
    changed URLs for IndexNow. Change = sha256 of the rendered <main>, so a CSS hash alone is not a change."""
    today = datetime.date.today().isoformat()
    prev = load_seo_state()
    state, changed, rows = {}, [], []
    for _, meta, _ in sorted(pages, key=lambda p: p[1]['url']):
        if 'noindex' in (meta.get('robots') or ''):
            continue
        html = out_path(meta['url']).read_text(encoding='utf-8')
        m = MAIN_RE.search(html)
        digest = hashlib.sha256((m.group(0) if m else html).encode('utf-8')).hexdigest()[:16]
        old = prev.get(meta['url'])
        lastmod = old['lastmod'] if old and old.get('hash') == digest else today
        if lastmod == today and (not old or old.get('hash') != digest):
            changed.append(site['origin'] + meta['url'])
        state[meta['url']] = {'hash': digest, 'lastmod': lastmod}
        links = ''.join(
            f'\n    <xhtml:link rel="alternate" hreflang="{lang}" href="{escape(site["origin"] + url)}"/>'
            for lang, url in (meta.get('alternates') or {}).items())
        rows.append(f'  <url>\n    <loc>{escape(site["origin"] + meta["url"])}</loc>\n    <lastmod>{lastmod}</lastmod>{links}\n  </url>')
    (OUT / 'sitemap.xml').write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
        + '\n'.join(rows) + '\n</urlset>\n', encoding='utf-8')
    (OUT / 'seo-state.json').write_text(json.dumps(state, indent=0, sort_keys=True), encoding='utf-8')
    (ROOT / 'indexnow-urls.txt').write_text(''.join(u + '\n' for u in changed), encoding='utf-8')
    print(f'sitemap: {len(rows)} urls, {len(changed)} changed since last deploy')
    return {url: v['lastmod'] for url, v in state.items()}


def git_first_date(path):
    """Day the source file first entered the repo (needs full history: fetch-depth 0 in CI)."""
    import subprocess
    try:
        out = subprocess.run(['git', 'log', '--diff-filter=A', '--follow', '--format=%cs', '--', str(path)],
                             cwd=ROOT, capture_output=True, text=True, timeout=20).stdout.split()
    except (OSError, subprocess.SubprocessError):
        return None
    return out[-1] if out else None


def add_article_schema(site, pages, lastmods):
    """Article JSON-LD (author, publisher, dates) for every guide that does not declare one itself.
    dateModified = the sitemap lastmod, so both always say the same thing."""
    count = 0
    for path, meta, _ in pages:
        dest = out_path(meta['url'])
        html = dest.read_text(encoding='utf-8')
        head = html[:html.find('</head>')]
        if 'class="guide-article"' not in html or '"Article"' in head.replace(' ', ''):
            continue
        h1 = re.search(r'<h1[^>]*>(.*?)</h1>', html, re.S)
        headline = re.sub(r'\s+', ' ', TAG_RE.sub('', h1.group(1))).strip() if h1 else meta['title']
        url = site['origin'] + meta['url']
        data = {
            '@context': 'https://schema.org', '@type': 'Article', '@id': url + '#article',
            'headline': headline, 'description': meta['description'], 'inLanguage': meta['lang'],
            'mainEntityOfPage': url,
            'author': {'@type': 'Person', 'name': 'Daniel Hajduk', 'url': 'https://www.linkedin.com/in/daniel-hajduk-/'},
            'publisher': {'@id': 'https://sigel-industries.com/#organization'},
            'image': site['origin'] + f"/assets/og/sigel-og-{meta['lang']}.jpg" if (OUT / f"assets/og/sigel-og-{meta['lang']}.jpg").exists() else None,
        }
        published = git_first_date(path)
        if published:
            data['datePublished'] = published
        if meta['url'] in lastmods:
            data['dateModified'] = lastmods[meta['url']]
        data = {k: v for k, v in data.items() if v}
        tag = json.dumps(data, ensure_ascii=False)
        dest.write_text(html.replace('</head>', f'<script type="application/ld+json">{tag}</script>\n</head>', 1), encoding='utf-8')
        count += 1
    print(f'article schema added to {count} guides')


def check_links():
    broken = []
    for page in OUT.rglob('*.html'):
        text = page.read_text(encoding='utf-8')
        ids = set(re.findall(r'\bid="([^"]+)"', text))
        for href in re.findall(r'(?:href|src)="([^"]+)"', text):
            if href.startswith(('http:', 'https:', 'mailto:', 'tel:', 'data:', '//')):
                continue
            target, _, frag = href.split('?')[0].partition('#')
            if not target:
                if frag and frag not in ids:
                    broken.append((page, href))
                continue
            resolved = (OUT / target.lstrip('/')) if target.startswith('/') else (page.parent / target)
            if resolved.is_dir():
                resolved = resolved / 'index.html'
            if not resolved.exists():
                broken.append((page, href))
    if broken:
        for page, href in broken:
            print(f'BROKEN {page.relative_to(OUT)} -> {href}', file=sys.stderr)
        raise SystemExit(f'{len(broken)} broken internal links')


if __name__ == '__main__':
    main()
