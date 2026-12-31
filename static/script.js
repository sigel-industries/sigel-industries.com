(() => {
  const doc = document;
  const body = doc.body;
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const $ = (sel, root = doc) => root.querySelector(sel);
  const $$ = (sel, root = doc) => Array.from(root.querySelectorAll(sel));

  // Page data rendered by the build from src/i18n/<lang>.yaml and src/site.yaml
  const site = JSON.parse($('#siteData')?.textContent || '{}');
  const lang = site.lang || body?.dataset.lang || 'cs';

  // Analytics events; gtag exists only after cookie consent
  function track(name, params = {}) {
    if (typeof window.gtag === 'function') window.gtag('event', name, params);
    if (name === 'generate_lead' && typeof window.fbq === 'function') window.fbq('track', 'Lead');
  }

  // Header, progress and mobile nav
  const header = $('#siteHeader');
  const progress = $('#progress');
  const menuToggle = $('#menuToggle');
  const mainNav = $('#mainNav');
  let scrollTicking = false;

  function updateScrollState() {
    const st = window.scrollY || 0;
    const max = doc.documentElement.scrollHeight - window.innerHeight;
    if (progress) progress.style.setProperty('--progress', `${max > 0 ? (st / max) * 100 : 0}%`);
    if (header) header.classList.toggle('scrolled', st > 10);
    scrollTicking = false;
  }

  window.addEventListener('scroll', () => {
    if (scrollTicking) return;
    scrollTicking = true;
    requestAnimationFrame(updateScrollState);
  }, { passive: true });
  updateScrollState();

  if (menuToggle && mainNav) {
    menuToggle.addEventListener('click', () => {
      const open = !mainNav.classList.contains('open');
      mainNav.classList.toggle('open', open);
      menuToggle.classList.toggle('open', open);
      menuToggle.setAttribute('aria-expanded', String(open));
      body.classList.toggle('menu-open', open);
    });
  }

  // Smooth anchors and menu close
  $$('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const href = a.getAttribute('href');
      if (!href || href === '#') return;
      const target = $(href);
      if (!target) return;
      e.preventDefault();
      mainNav?.classList.remove('open');
      menuToggle?.classList.remove('open');
      menuToggle?.setAttribute('aria-expanded', 'false');
      body.classList.remove('menu-open');
      target.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
    });
  });

  // Active nav
  const navLinks = $$('.main-nav a[href^="#"]');
  const navTargets = navLinks.map((link) => $(link.getAttribute('href'))).filter(Boolean);
  if (navTargets.length) {
    const navObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const id = `#${entry.target.id}`;
        navLinks.forEach((link) => link.classList.toggle('active', link.getAttribute('href') === id));
      });
    }, { rootMargin: '-35% 0px -55% 0px', threshold: 0 });
    navTargets.forEach((target) => navObserver.observe(target));
  }

  // Reveal animation + count-up
  const scoreEl = $('#scoreNum');
  let countedScore = false;

  function countUp(el, target, duration = 1200) {
    if (!el) return;
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min((now - start) / duration, 1);
      const smooth = p * p * (3 - 2 * p);
      el.textContent = Math.round(smooth * target);
      if (p < 1) requestAnimationFrame(tick);
      else el.textContent = String(target);
    };
    requestAnimationFrame(tick);
  }

  function revealNow(el) {
    if (!el) return;
    el.classList.add('visible');
    if (el.classList.contains('hero-visual') && !countedScore) {
      countedScore = true;
      setTimeout(() => countUp(scoreEl, Number(site.report?.technika?.score || scoreEl?.dataset.score || 0), 1200), 160);
    }
    if (el.id === 'flow' || el.id === 'reportWrap') el.classList.add('visible');
  }

  const revealTargets = $$('.reveal, #flow, #reportWrap');
  if ('IntersectionObserver' in window) {
    const revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        revealNow(entry.target);
        revealObserver.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

    revealTargets.forEach((el) => revealObserver.observe(el));
  } else {
    revealTargets.forEach(revealNow);
  }

  const diagList = $('#diagList');
  if (diagList) {
    if ('IntersectionObserver' in window) {
      const diagObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          $$('.diag-row', entry.target).forEach((row, i) => {
            setTimeout(() => row.classList.add('visible'), i * 80);
          });
          diagObserver.unobserve(entry.target);
        });
      }, { threshold: 0.1 });
      diagObserver.observe(diagList);
    } else {
      $$('.diag-row', diagList).forEach((row) => row.classList.add('visible'));
    }
  }

  // Report tabs (copy from site.report)
  const reportScore = $('#reportScore');
  const reportKicker = $('#reportKicker');
  const reportTitle = $('#reportTitle');
  const reportText = $('#reportText');
  const reportItems = $('.report-mini-grid');
  const reportMeters = $$('.report-meter');
  const reportRing = $('.report-score-ring');
  $$('.report-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      $$('.report-tab').forEach((item) => { item.classList.remove('active'); item.setAttribute('aria-selected', 'false'); });
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      $('#reportPanel')?.setAttribute('aria-labelledby', tab.id);
      const data = site.report?.[tab.dataset.reportTab];
      if (!data) return;
      if (reportScore) reportScore.textContent = data.score;
      if (reportKicker) reportKicker.textContent = data.kicker;
      if (reportTitle) reportTitle.textContent = data.title;
      if (reportText) reportText.textContent = data.text;
      if (reportItems && data.items) reportItems.innerHTML = data.items.map((item) => `<span>${item}</span>`).join('');
      if (reportRing) reportRing.style.setProperty('--score', data.score);
      const prioTitle = $('#reportPrioTitle');
      const prioList = $('#reportPrioList');
      if (prioTitle && data.prio_title) prioTitle.textContent = data.prio_title;
      if (prioList && data.prio) {
        prioList.replaceChildren(...data.prio.map(([text, meta], i) => {
          const li = doc.createElement('li');
          const n = doc.createElement('b'); n.textContent = String(i + 1).padStart(2, '0');
          const t = doc.createElement('span'); t.textContent = text;
          const m = doc.createElement('em'); m.textContent = meta;
          li.append(n, t, m);
          return li;
        }));
      }
      if (data.bars) {
        reportMeters.forEach((meter, i) => {
          const value = data.bars[i] ?? 0;
          const num = $('b', meter);
          if (num) num.textContent = value;
          $('i', meter)?.style.setProperty('--v', `${value}%`);
        });
      }
    });
  });

  // Cursor
  const cursor = $('#cursor');
  if (cursor && window.matchMedia('(hover:hover)').matches) {
    document.addEventListener('mousemove', (e) => {
      cursor.style.left = `${e.clientX}px`;
      cursor.style.top = `${e.clientY}px`;
      cursor.classList.add('on');
    });
    $$('a, button, .interactive-card, .problem-card, .use-card, .agency-card, summary').forEach((el) => {
      el.addEventListener('mouseenter', () => cursor.classList.add('big'));
      el.addEventListener('mouseleave', () => cursor.classList.remove('big'));
    });
  }


  // V18.9 hero motion preview: subtle desktop parallax only
  const heroScene = $('.hero-monolith');
  const heroVisual = $('.hero-visual', heroScene || doc);
  if (heroScene && heroVisual && !prefersReduced && window.matchMedia('(hover:hover)').matches) {
    let heroMotionFrame = 0;
    let heroTargetX = 0;
    let heroTargetY = 0;

    function applyHeroMotion() {
      heroVisual.style.setProperty('--hero-x', heroTargetX.toFixed(3));
      heroVisual.style.setProperty('--hero-y', heroTargetY.toFixed(3));
      heroMotionFrame = 0;
    }

    heroScene.addEventListener('pointermove', (e) => {
      const rect = heroScene.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / Math.max(1, rect.width) - .5) * 2;
      const y = ((e.clientY - rect.top) / Math.max(1, rect.height) - .5) * 2;
      heroTargetX = Math.max(-1, Math.min(1, x));
      heroTargetY = Math.max(-1, Math.min(1, y));
      if (!heroMotionFrame) heroMotionFrame = requestAnimationFrame(applyHeroMotion);
    }, { passive: true });

    heroScene.addEventListener('pointerleave', () => {
      heroTargetX = 0;
      heroTargetY = 0;
      if (!heroMotionFrame) heroMotionFrame = requestAnimationFrame(applyHeroMotion);
    }, { passive: true });
  }

  // Hero canvas
  function initParticleCanvas(canvas, opts = {}) {
    if (!canvas || prefersReduced) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let raf = 0;
    const count = opts.count || 56;
    const maxDistance = opts.maxDistance || 112;
    const palettes = opts.palettes || [[77,223,200], [123,159,255], [126,107,255], [255,140,71]];
    const particles = Array.from({ length: count }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: Math.random() * 1.7 + .45,
      vx: (Math.random() - .5) * .00034,
      vy: (Math.random() - .5) * .00034,
      opacity: Math.random() * .5 + .15,
      col: palettes[Math.floor(Math.random() * palettes.length)]
    }));

    let mouseX = .55;
    let mouseY = .28;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function draw() {
      ctx.clearRect(0, 0, width, height);

      const gx = width * (opts.gx || .54);
      const gy = height * (opts.gy || .42);
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, width * .58);
      grad.addColorStop(0, 'rgba(77,223,200,.032)');
      grad.addColorStop(1, 'transparent');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const a = particles[i];
        for (let j = i + 1; j < particles.length; j++) {
          const b = particles[j];
          const dx = (a.x - b.x) * width;
          const dy = (a.y - b.y) * height;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < maxDistance) {
            const [r, g, bl] = a.col;
            ctx.beginPath();
            ctx.moveTo(a.x * width, a.y * height);
            ctx.lineTo(b.x * width, b.y * height);
            ctx.strokeStyle = `rgba(${r},${g},${bl},${.18 * (1 - dist / maxDistance)})`;
            ctx.lineWidth = .65;
            ctx.stroke();
          }
        }
      }

      particles.forEach((p) => {
        p.x += p.vx + (mouseX - .5) * .00007;
        p.y += p.vy + (mouseY - .5) * .00007;
        if (p.x < 0) p.x = 1;
        if (p.x > 1) p.x = 0;
        if (p.y < 0) p.y = 1;
        if (p.y > 1) p.y = 0;
        const [r, g, b] = p.col;
        ctx.beginPath();
        ctx.arc(p.x * width, p.y * height, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r},${g},${b},${p.opacity})`;
        ctx.fill();
      });

      raf = requestAnimationFrame(draw);
    }

    resize();
    window.addEventListener('resize', resize, { passive: true });
    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      mouseX = (e.clientX - rect.left) / Math.max(1, width);
      mouseY = (e.clientY - rect.top) / Math.max(1, height);
    });

    const visibility = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        if (!raf) draw();
      } else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    });
    visibility.observe(canvas);
    draw();
  }

  initParticleCanvas($('#heroCanvas'), { count: window.innerWidth < 760 ? 34 : 58, maxDistance: 115, gx: .62, gy: .42 });
  initParticleCanvas($('#signalCanvas'), { count: window.innerWidth < 760 ? 24 : 34, maxDistance: 96, gx: .5, gy: .5 });

  // hero v3: the scan beam travels the full height of the target frame
  const heroTarget = $('.hero-target');
  if (heroTarget) {
    const setScan = () => heroTarget.style.setProperty('--scan-h', heroTarget.offsetHeight + 'px');
    setScan();
    if ('ResizeObserver' in window) new ResizeObserver(setScan).observe(heroTarget);
  }
  // hero v3: findings appear one by one, then the priority; loops while the hero is on screen
  const heroConsole = $('[data-hero-console]');
  if (heroConsole && !prefersReduced && window.matchMedia('(min-width: 761px)').matches) {
    const lines = $$('.hc-line', heroConsole);
    const tags = $$('.ht-tag');
    const prio = $('.hc-prio', heroConsole);
    heroConsole.classList.add('is-live');
    let timers = [];
    let running = false;
    const clear = () => { timers.forEach(clearTimeout); timers = []; };
    const at = (ms, fn) => timers.push(setTimeout(fn, ms));
    const cycle = () => {
      lines.forEach((l) => l.classList.remove('on', 'typing'));
      tags.forEach((g) => g.classList.remove('on'));
      prio?.classList.remove('on');
      lines.forEach((line, i) => {
        at(500 + i * 950, () => { line.classList.add('on', 'typing'); tags[i]?.classList.add('on'); });
        at(500 + i * 950 + 700, () => line.classList.remove('typing'));
      });
      const done = 500 + lines.length * 950;
      at(done, () => prio?.classList.add('on'));
      at(done + 7000, () => { lines.forEach((l) => l.classList.remove('on')); tags.forEach((g) => g.classList.remove('on')); prio?.classList.remove('on'); });
      at(done + 7600, cycle);
    };
    const start = () => { if (!running) { running = true; cycle(); } };
    const stop = () => { running = false; clear(); lines.forEach((l) => l.classList.add('on')); tags.forEach((g) => g.classList.add('on')); prio?.classList.add('on'); };
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entries) => entries.forEach((en) => (en.isIntersecting ? start() : stop())), { threshold: .25 }).observe(heroConsole);
    } else start();
  }


  // Guide table of contents: highlight the section being read
  const tocLinks = $$('.guide-toc-m a');
  const tocNum = $('[data-toc-num]');
  const tocCurrent = $('[data-toc-current]');
  if (tocLinks.length && 'IntersectionObserver' in window) {
    const byId = new Map(tocLinks.map((link) => [link.getAttribute('href').slice(1), link]));
    const tocObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const current = byId.get(entry.target.id);
        let passed = true;
        tocLinks.forEach((link) => {
          if (link === current) passed = false;
          link.classList.toggle('is-active', link === current);
          link.classList.toggle('is-read', passed);
        });
        if (current && tocCurrent) {
          tocCurrent.textContent = current.textContent.replace(/^\d+/, '').trim();
          if (tocNum) tocNum.textContent = $('span', current)?.textContent || '';
        }
      });
    }, { rootMargin: '-20% 0px -70% 0px', threshold: 0 });
    $$('.guide-article h2[id]').forEach((h) => tocObserver.observe(h));
    // above the first chapter the bar shows chapter 01 again
    const firstHeading = $('.guide-article h2[id]');
    window.addEventListener('scroll', () => {
      if (!firstHeading || firstHeading.getBoundingClientRect().top < window.innerHeight * .2) return;
      tocLinks.forEach((link, i) => { link.classList.toggle('is-active', i === 0); link.classList.remove('is-read'); });
      if (tocCurrent) tocCurrent.textContent = tocLinks[0].textContent.replace(/^\d+/, '').trim();
      if (tocNum) tocNum.textContent = '01';
    }, { passive: true });
  }

  // Mobile table of contents closes after picking a section
  $$('.guide-toc-m a').forEach((link) => link.addEventListener('click', () => link.closest('details')?.removeAttribute('open')));

  // Detail modals for problem cards and system/product layers (copy from site.modal)
  const modal = $('#infoModal');
  const modalKicker = $('#modalKicker');
  const modalTitle = $('#modalTitle');
  const modalLead = $('#modalLead');
  const modalGrid = $('#modalGrid');
  const modalCta = $('#modalCta');
  const modalNote = $('#modalNote');
  let lastModalTrigger = null;

  function openInfoModal(key, trigger) {
    const data = site.modal?.[key];
    if (!modal || !data) return;
    lastModalTrigger = trigger || null;
    const theme = key === 'system-process' ? 'system' : (key.startsWith('use-') ? 'use' : 'problem');
    modal.dataset.theme = theme;
    modal.dataset.key = key;
    if (modalKicker) modalKicker.textContent = data.kicker || 'Detail';
    if (modalTitle) modalTitle.textContent = data.title || '';
    if (modalLead) modalLead.textContent = data.lead || '';
    if (modalCta) modalCta.textContent = data.cta || site.modalDefaults?.cta || '';
    if (modalGrid) {
      modalGrid.innerHTML = (data.items || []).map(([title, text], index) => `
        <article class="${index === 0 ? 'is-featured' : ''}">
          <strong>${title}</strong>
          <p>${text}</p>
        </article>
      `).join('');
    }
    if (modalNote) {
      modalNote.textContent = data.note || site.modalDefaults?.note || '';
    }
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    body.classList.add('modal-open');
    $('.modal-close', modal)?.focus();
  }

  function closeInfoModal() {
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    body.classList.remove('modal-open');
    lastModalTrigger?.focus?.();
  }

  $$('[data-modal-target]').forEach((btn) => {
    btn.addEventListener('click', () => openInfoModal(btn.getAttribute('data-modal-target'), btn));
  });
  $$('[data-modal-close]').forEach((btn) => btn.addEventListener('click', closeInfoModal));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.hidden) closeInfoModal();
  });

  // Detail CTA: products sold directly open the order form, cooperation topics open the contact form
  modalCta?.addEventListener('click', () => {
    const topic = site.modal?.[modal?.dataset.key]?.inquiry;
    if (topic) openContactModal(topic);
    else openOrderModal(modal?.dataset.key || 'detail');
  });

  // Contact form for non-order requests (agency pilot, lead research, benchmark)
  const contactModal = $('#contactModal');
  const contactForm = $('#contactForm');
  function openContactModal(topic) {
    if (!contactModal || !contactForm) return;
    if (modal && !modal.hidden) { modal.hidden = true; modal.setAttribute('aria-hidden', 'true'); }
    contactForm.dataset.inquiry = topic;
    const label = site.contactTopics?.[topic];
    const topicEl = $('#contactTopic', contactModal);
    if (topicEl && label) topicEl.textContent = label;
    contactModal.classList.add('is-open');
    contactModal.setAttribute('aria-hidden', 'false');
    body.classList.add('modal-open');
    track('contact_open', { topic });
    setTimeout(() => $('#contactEmail', contactModal)?.focus(), 40);
  }
  function closeContactModal() {
    contactModal?.classList.remove('is-open');
    contactModal?.setAttribute('aria-hidden', 'true');
    body.classList.remove('modal-open');
  }
  $$('[data-contact-close]', contactModal || doc).forEach((el) => el.addEventListener('click', closeContactModal));
  $$('[data-contact-open]').forEach((el) => el.addEventListener('click', () => openContactModal(el.dataset.contactOpen)));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && contactModal?.classList.contains('is-open')) closeContactModal(); });


  // Order modal. Markup and copy are rendered by the build in the page language (src/i18n).
  // Backend: Google Apps Script (apps-script/Code.gs) answering JSON {ok, id}.
  // An order is shown as accepted only after the backend confirms it.
  const orderModal = $('#orderModal');
  const orderForm = $('#orderForm');
  const orderSummaryStatus = $('#summaryStatus');
  const orderSummaryCard = $('#summaryCard');
  const orderDoneMeta = $('#doneMeta');
  const orderMailFallback = $('#orderMailFallback');
  const orderConfirm = $('#confirmOrder');
  const T = site.order || {};
  let pendingOrderPayload = null;
  let orderSending = false;

  function orderEsc(value) {
    return String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
  }
  // Discount coupon: the backend validates the code and computes the final price;
  // the page only previews it with the same rounding.
  let orderCoupon = null; // { code, percent }
  // Several websites in one order: each one is its own Single report, the price is unit price × count.
  // The backend recomputes the same total from the submitted list.
  const ORDER_MAX_SITES = Number(site.orderMaxSites) || 5;
  function orderSiteInputs() { return $$('[data-site-list] input', orderModal); }
  function orderSiteKey(value) { return normalizeOrderWebsite(value).toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, ''); }
  function orderSites() {
    const seen = new Set();
    return orderSiteInputs().map((el) => normalizeOrderWebsite(el.value)).filter((url) => {
      const key = orderSiteKey(url);
      if (!url || seen.has(key)) return false;
      seen.add(key); return true;
    });
  }
  function orderSiteCount() { return Math.min(ORDER_MAX_SITES, Math.max(1, orderSites().length)); }
  function orderListPrice(currency) { return T.prices?.[currency] || ''; }
  function orderAmount(label) { return Number(String(label).replace(/[^\d]/g, '')) || 0; }
  function orderPriceLabel(currency, amount) {
    return orderListPrice(currency).replace(/\d[\d\s\u00a0.,]*\d|\d/, new Intl.NumberFormat(document.documentElement.lang || 'cs').format(amount));
  }
  function orderListTotal(currency) { return orderPriceLabel(currency, orderAmount(orderListPrice(currency)) * orderSiteCount()); }
  function orderPrice(currency) {
    const total = orderAmount(orderListPrice(currency)) * orderSiteCount();
    if (!orderCoupon) return orderPriceLabel(currency, total);
    return orderPriceLabel(currency, Math.round(total * (100 - orderCoupon.percent) / 100));
  }
  function orderPriceCalc(currency) {
    const count = orderSiteCount();
    return count > 1 ? `${count} × ${orderListPrice(currency)}` : '';
  }
  function updateOrderPrice() {
    const currency = $('#orderCurrency', orderModal)?.value || T.defaultCurrency;
    const price = orderPrice(currency);
    const priceEl = $('[data-order-price]', orderModal);
    const oldEl = $('[data-order-price-old]', orderModal);
    const calcEl = $('[data-order-price-calc]', orderModal);
    if (priceEl) priceEl.textContent = price;
    if (oldEl) { oldEl.hidden = !orderCoupon; oldEl.textContent = orderCoupon ? orderListTotal(currency) : ''; }
    if (calcEl) { const calc = orderPriceCalc(currency); calcEl.hidden = !calc; calcEl.textContent = calc; }
    if (orderConfirm) orderConfirm.textContent = String(T.submitOrder || '').replace('{price}', price);
  }
  function updateOrderSiteControls() {
    const rows = $$('[data-site-list] .sigel-site-row', orderModal);
    const add = $('[data-site-add]', orderModal);
    if (add) add.hidden = rows.length >= ORDER_MAX_SITES;
    const multi = $('[data-site-multi]', orderModal);
    if (multi) multi.hidden = rows.length < 2;
  }
  function addOrderSiteRow() {
    const list = $('[data-site-list]', orderModal);
    const tpl = $('[data-site-row-template]', orderModal);
    if (!list || !tpl || $$('.sigel-site-row', list).length >= ORDER_MAX_SITES) return;
    const row = tpl.content.firstElementChild.cloneNode(true);
    list.appendChild(row);
    updateOrderSiteControls();
    $('input', row)?.focus();
  }
  function removeExtraOrderSiteRows() {
    $$('[data-site-list] .sigel-site-row', orderModal).slice(1).forEach((row) => row.remove());
    updateOrderSiteControls();
  }
  async function applyOrderCoupon() {
    const input = $('#orderCoupon', orderModal);
    const status = $('[data-coupon-status]', orderModal);
    const code = String(input?.value || '').trim().toUpperCase();
    setOrderError('coupon', '');
    if (!code) { orderCoupon = null; if (status) status.textContent = ''; updateOrderPrice(); return true; }
    if (orderCoupon && orderCoupon.code === code) return true;
    if (status) status.textContent = T.couponChecking;
    let result = null;
    try {
      const response = await fetch(`${site.endpoint}?action=coupon&code=${encodeURIComponent(code)}`, { redirect: 'follow' });
      result = await response.json();
    } catch (error) { result = null; }
    if (result?.ok && result.valid && result.percent > 0) {
      orderCoupon = { code, percent: Number(result.percent) };
      if (status) status.textContent = String(T.couponOk).replace('{percent}', orderCoupon.percent);
      track('coupon_applied', { coupon: code });
    } else {
      orderCoupon = null;
      if (status) status.textContent = '';
      setOrderError('coupon', T.couponBad);
    }
    updateOrderPrice();
    return Boolean(orderCoupon);
  }
  function setOrderStep(step) {
    $$('.sigel-order-view', orderModal).forEach((el) => el.classList.toggle('is-active', el.dataset.view === step));
    const order = ['form', 'summary', 'done'];
    const activeIndex = order.indexOf(step);
    $$('.sigel-order-dot', orderModal).forEach((dot) => {
      const dotIndex = order.indexOf(dot.dataset.stepDot);
      dot.classList.toggle('is-active', dot.dataset.stepDot === step);
      dot.classList.toggle('is-done', dotIndex < activeIndex);
    });
    $('.sigel-order-dialog', orderModal).scrollTop = 0;
  }
  function clearOrderErrors() { $$('[data-error-for]', orderModal).forEach((el) => { el.textContent = ''; }); }
  function setOrderError(name, message) {
    const el = $(`[data-error-for="${name}"]`, orderModal);
    if (el) el.textContent = message;
  }
  function resetOrderStatus() {
    if (orderSummaryStatus) { orderSummaryStatus.className = 'sigel-order-status'; orderSummaryStatus.textContent = ''; }
    if (orderMailFallback) orderMailFallback.hidden = true;
  }
  function showOrderStatus(type, message) {
    if (!orderSummaryStatus) return;
    orderSummaryStatus.className = `sigel-order-status ${type === 'ok' ? 'is-ok' : 'is-bad'}`;
    orderSummaryStatus.textContent = message;
  }
  function normalizeOrderWebsite(value) {
    const raw = String(value || '').trim();
    if (!raw || /\s/.test(raw) || /^https?:\/\//i.test(raw)) return raw;
    return `https://${raw}`;
  }
  function validateOrderUrl(value) {
    try {
      const url = new URL(normalizeOrderWebsite(value));
      return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.includes('.') && /^[a-z0-9.-]+$/i.test(url.hostname);
    } catch { return false; }
  }
  function validOrderEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());
  }
  function validOrderPhone(value) {
    const v = String(value || '').trim();
    return !v || /^[+()0-9\s.-]{7,22}$/.test(v);
  }
  function validOrderCompanyId(value) {
    const v = String(value || '').trim();
    if (/^\d+$/.test(v)) return /^\d{8}$/.test(v); // CZ/SK IČO
    return /^[A-Za-z0-9 .\-_/]{3,32}$/.test(v);
  }
  function createOrderId(date) {
    const pad = (n) => String(n).padStart(2, '0');
    const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
    return `SIGEL-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${rand}`;
  }
  function formatOrderLocalDateTime(date) {
    return new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date).replace(' ', 'T');
  }
  function orderPayloadFromForm() {
    const data = Object.fromEntries(new FormData(orderForm).entries());
    const now = new Date();
    const currency = data.currency || T.defaultCurrency;
    return {
      kind: 'order',
      id: createOrderId(now),
      createdAt: now.toISOString(),
      createdAtLocal: formatOrderLocalDateTime(now),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown',
      source: 'sigel-industries-web',
      page: location.pathname,
      language: lang,
      customerType: 'company',
      status: 'new_order',
      paymentStatus: 'invoice_pending',
      deliveryStatus: 'waiting_for_payment',
      price: orderPrice(currency),
      priceBeforeDiscount: orderCoupon ? orderListTotal(currency) : '',
      priceCalc: orderPriceCalc(currency),
      coupon: orderCoupon ? orderCoupon.code : '',
      discountPercent: orderCoupon ? orderCoupon.percent : '',
      currency,
      website: orderSites().join(' | '),
      websites: orderSites(),
      websiteCount: orderSites().length,
      company: data.company?.trim() || '',
      ico: data.ico?.trim() || '',
      dic: data.dic?.trim() || '',
      billing: data.billing?.trim() || '',
      contactPerson: data.contactPerson?.trim() || '',
      email: data.email?.trim() || '',
      phone: data.phone?.trim() || '',
      reportLanguage: data.reportLanguage || '',
      note: data.note?.trim() || '',
      termsConsent: Boolean(orderForm.termsConsent.checked),
      privacyConsent: Boolean(orderForm.privacyConsent.checked),
      website_extra: data.website_extra || ''
    };
  }
  function validateOrderForm(payload) {
    clearOrderErrors(); resetOrderStatus();
    if (payload.website_extra) return false;
    let ok = true;
    const siteKeys = new Set();
    let siteError = '';
    orderSiteInputs().forEach((el, i) => {
      const value = el.value.trim();
      let bad = '';
      if (!value) bad = i === 0 ? T.websiteError : '';
      else if (!validateOrderUrl(value)) bad = T.websiteError;
      else if (siteKeys.has(orderSiteKey(value))) bad = T.websiteDuplicate;
      if (value) siteKeys.add(orderSiteKey(value));
      el.setAttribute('aria-invalid', bad ? 'true' : 'false');
      if (bad && !siteError) siteError = bad;
    });
    if (siteError) { setOrderError('website', siteError); ok = false; }
    if (!payload.company || payload.company.length < 2) { setOrderError('company', T.requiredError); ok = false; }
    if (!payload.ico || !validOrderCompanyId(payload.ico)) { setOrderError('ico', T.icoRequired); ok = false; }
    if (!payload.billing || payload.billing.length < 8) { setOrderError('billing', T.requiredError); ok = false; }
    if (!validOrderEmail(payload.email)) { setOrderError('email', T.emailError); ok = false; }
    if (!validOrderPhone(payload.phone)) { setOrderError('phone', T.phoneError); ok = false; }
    if (!payload.termsConsent || !payload.privacyConsent) { setOrderError('consents', T.consentsError); ok = false; }
    return ok;
  }
  function orderSummaryRows(payload) {
    const L = T.summaryLabels || {};
    return [
      ['website', payload.websites.join(', '), payload.websites.length > 1], ['company', payload.company], ['ico', payload.ico], ['dic', payload.dic || '—'],
      ['contactPerson', payload.contactPerson || '—'], ['email', payload.email], ['phone', payload.phone || '—'],
      ['billing', payload.billing, true], ['reportLanguage', payload.reportLanguage],
      ['price', `${payload.price} · ${payload.currency}${payload.priceCalc ? ` (${payload.priceCalc})` : ''}`],
      ...(payload.coupon ? [['coupon', `${payload.coupon} (−${payload.discountPercent} %, ${payload.priceBeforeDiscount})`]] : []),
      ['note', payload.note || '—', true]
    ].map(([key, value, wide]) => ({ label: L[key] || key, value, wide }));
  }
  function renderOrderSummary(payload) {
    orderSummaryCard.innerHTML = orderSummaryRows(payload).map(({ label, value, wide }) => `
      <div class="sigel-summary-item ${wide ? 'is-wide' : ''}">
        <span>${orderEsc(label)}</span>
        <strong>${orderEsc(value)}</strong>
      </div>
    `).join('');
  }
  function prepareMailFallback(payload) {
    if (!orderMailFallback) return;
    const lines = orderSummaryRows(payload).map(({ label, value }) => `${label}: ${value}`);
    lines.unshift(`ID: ${payload.id}`);
    orderMailFallback.href = `mailto:${site.email}?subject=${encodeURIComponent(`${T.mailSubject} ${payload.id}`)}&body=${encodeURIComponent(lines.join('\n'))}`;
    orderMailFallback.hidden = false;
  }
  function renderOrderDone(payload) {
    orderDoneMeta.innerHTML = `<strong>${orderEsc(payload.id)}</strong><br>${orderEsc(payload.createdAtLocal)} · ${orderEsc(payload.price)} · ${orderEsc(payload.websites.join(', '))}<br>${orderEsc(payload.email)}`;
  }

  // ARES autofill: a valid Czech IČO fills company, DIČ and address via the backend (?action=ares).
  // Only fields that are empty or were filled by a previous lookup are overwritten.
  function validCzIco(value) {
    if (!/^\d{8}$/.test(value)) return false;
    const d = value.split('').map(Number);
    const sum = d.slice(0, 7).reduce((acc, n, i) => acc + n * (8 - i), 0);
    const r = sum % 11;
    return d[7] === (r === 0 ? 1 : r === 1 ? 0 : 11 - r);
  }
  function initAresLookup() {
    const ico = $('#orderIco', orderModal);
    const status = $('[data-ares-status]', orderModal);
    if (!ico || !status) return;
    const hint = status.textContent;
    const targets = { company: $('#orderCompany', orderModal), dic: $('#orderDic', orderModal), address: $('#orderBilling', orderModal) };
    let requested = '';
    const setStatus = (text) => { status.textContent = text; };
    async function lookup() {
      const value = ico.value.replace(/\s+/g, '');
      if (!validCzIco(value)) {
        requested = '';
        setStatus(hint);
        // digits failing the check are a typo; letters mean a foreign registry number, which is fine
        if (/^\d+$/.test(value)) setOrderError('ico', T.icoInvalid);
        return;
      }
      if (value === requested) return;
      requested = value;
      setStatus(T.aresLoading);
      try {
        const response = await fetch(`${site.endpoint}?action=ares&ico=${encodeURIComponent(value)}`, { redirect: 'follow' });
        const result = await response.json();
        if (requested !== value) return; // a newer lookup started
        if (result?.ok && result.found) {
          Object.entries(targets).forEach(([key, field]) => {
            if (!field || !result[key]) return;
            if (!field.value.trim() || field.dataset.ares === 'filled') { field.value = result[key]; field.dataset.ares = 'filled'; }
          });
          setStatus(T.aresFilled);
          track('ares_autofill', { found: true });
        } else if (result?.ok && result.found === false) {
          setStatus(T.aresNotFound);
          track('ares_autofill', { found: false });
        } else {
          setStatus(hint); // backend without ARES support: stay silent, manual entry works
        }
      } catch (error) {
        if (requested === value) setStatus(hint);
      }
    }
    ico.addEventListener('input', () => {
      setOrderError('ico', '');
      if (ico.value.replace(/\s+/g, '').length === 8) lookup();
      else { requested = ''; setStatus(hint); }
    });
    ico.addEventListener('blur', lookup);
    Object.values(targets).forEach((field) => field?.addEventListener('input', () => { delete field.dataset.ares; }));
    orderForm.addEventListener('reset', () => { requested = ''; setStatus(hint); Object.values(targets).forEach((f) => f && delete f.dataset.ares); });
  }

  // POST as text/plain: a CORS "simple request" (no preflight, which Apps Script cannot answer),
  // yet the JSON response is readable, so success is only shown when the backend confirms it.
  async function postToBackend(payload) {
    const response = await fetch(site.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow'
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json();
    if (!result || result.ok !== true) throw new Error(result?.error || 'backend_rejected');
    return result;
  }

  function openOrderModal(source) {
    if (!orderModal || !orderForm) return;
    const info = $('#infoModal');
    if (info && !info.hidden) { info.hidden = true; info.setAttribute('aria-hidden', 'true'); }
    clearOrderErrors(); resetOrderStatus();
    if (!orderSending) pendingOrderPayload = null;
    setOrderStep('form');
    orderModal.classList.add('is-open');
    orderModal.setAttribute('aria-hidden', 'false');
    body.classList.add('modal-open');
    // not `source`: GA4 reads that parameter as the visit's traffic source
    track('order_open', { cta_source: source || 'button', page_path: location.pathname });
    setTimeout(() => $('#orderWebsite', orderModal)?.focus(), 40);
  }
  function closeOrderModal() {
    orderModal?.classList.remove('is-open');
    orderModal?.setAttribute('aria-hidden', 'true');
    body.classList.remove('modal-open');
  }

  if (orderModal && orderForm) {
    updateOrderPrice();
    $$('[data-order-close]', orderModal).forEach((el) => el.addEventListener('click', closeOrderModal));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && orderModal.classList.contains('is-open')) closeOrderModal(); });
    $('[data-coupon-apply]', orderModal)?.addEventListener('click', applyOrderCoupon);
    $('[data-site-add]', orderModal)?.addEventListener('click', addOrderSiteRow);
    $('[data-site-list]', orderModal)?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-site-remove]');
      if (!btn) return;
      btn.closest('.sigel-site-row')?.remove();
      updateOrderSiteControls(); updateOrderPrice(); setOrderError('website', '');
      $('#orderWebsite', orderModal)?.focus();
    });
    $('[data-site-list]', orderModal)?.addEventListener('input', updateOrderPrice);
    orderForm.addEventListener('reset', () => setTimeout(() => { removeExtraOrderSiteRows(); updateOrderPrice(); }, 0));
    updateOrderSiteControls();
    $('#orderCoupon', orderModal)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyOrderCoupon(); } });
    $('#orderCoupon', orderModal)?.addEventListener('input', (e) => {
      if (orderCoupon && e.target.value.trim().toUpperCase() !== orderCoupon.code) {
        orderCoupon = null; updateOrderPrice();
        const status = $('[data-coupon-status]', orderModal); if (status) status.textContent = '';
      }
      setOrderError('coupon', '');
    });
    orderForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      // A typed but not applied code is checked first; an invalid one stops the form instead of being silently dropped.
      if (!(await applyOrderCoupon()) && $('#orderCoupon', orderModal)?.value.trim()) return;
      const payload = orderPayloadFromForm();
      if (!validateOrderForm(payload)) return;
      pendingOrderPayload = payload;
      renderOrderSummary(payload);
      setOrderStep('summary');
      track('order_summary', { currency: payload.currency, websites: payload.websiteCount });
    });
    $('#backToForm', orderModal)?.addEventListener('click', () => setOrderStep('form'));
    orderConfirm?.addEventListener('click', async () => {
      if (!pendingOrderPayload || orderSending) return;
      orderSending = true;
      orderConfirm.disabled = true;
      resetOrderStatus();
      showOrderStatus('ok', T.sending);
      const payload = pendingOrderPayload;
      try {
        const result = await postToBackend(payload);
        payload.id = result.id || payload.id;
        renderOrderDone(payload);
        setOrderStep('done');
        orderForm.reset();
        orderCoupon = null;
        const couponStatus = $('[data-coupon-status]', orderModal); if (couponStatus) couponStatus.textContent = '';
        updateOrderPrice();
        pendingOrderPayload = null;
        track('generate_lead', { currency: payload.currency, value: orderAmount(payload.price), lead_source: 'order_form' });
      } catch (error) {
        console.error('Order not accepted by backend:', error);
        showOrderStatus('bad', T.sendError);
        prepareMailFallback(payload);
        track('order_error', { error: String(error.message || error).slice(0, 90) });
      } finally {
        orderSending = false;
        orderConfirm.disabled = false;
      }
    });
    $('#newOrder', orderModal)?.addEventListener('click', () => {
      pendingOrderPayload = null;
      clearOrderErrors(); resetOrderStatus(); orderForm.reset(); updateOrderPrice(); setOrderStep('form');
      setTimeout(() => $('#orderWebsite', orderModal)?.focus(), 40);
    });
    $('#orderCurrency', orderModal)?.addEventListener('change', updateOrderPrice);
    initAresLookup();
    orderMailFallback?.addEventListener('click', () => track('order_mail_fallback'));
    $$('[data-order-open]').forEach((btn) => btn.addEventListener('click', (e) => {
      e.preventDefault();
      openOrderModal(btn.dataset.track || btn.closest('section')?.id || 'button');
    }));
    // hero: typing a URL starts the order with the address already filled in
    $$('form[data-hero-url]').forEach((form) => form.addEventListener('submit', (e) => {
      e.preventDefault();
      const value = (form.elements.url?.value || '').trim().replace(/^https?:\/\//i, '');
      openOrderModal('hero-url');
      const site = $('#orderWebsite', orderModal);
      if (site && value) {
        site.value = 'https://' + value;
        setTimeout(() => {
          const next = $$('input[id^="order"], select[id^="order"], textarea[id^="order"]', orderForm).find((el) => el !== site && !el.value && el.offsetParent);
          (next || site).focus();
        }, 60);
      }
    }));
  }

  // Inquiry forms (e.g. Company Intelligence pilot) share the same backend
  $$('form[data-inquiry]').forEach((form) => {
    const status = $('[data-inquiry-status]', form);
    const submit = $('button[type="submit"]', form);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      if (data.website_extra) return;
      $$('[data-error-for]', form).forEach((el) => { el.textContent = ''; });
      let ok = true;
      $$('[required]', form).forEach((field) => {
        const value = field.type === 'checkbox' ? field.checked : String(field.value || '').trim();
        const invalid = !value || (field.type === 'email' && !validOrderEmail(field.value));
        if (invalid) { ok = false; const err = $(`[data-error-for="${field.name}"]`, form); if (err) err.textContent = form.dataset.errorRequired || ''; }
      });
      if (!ok) return;
      const now = new Date();
      const payload = { kind: 'inquiry', product: form.dataset.inquiry, id: createOrderId(now).replace('SIGEL-', 'INQ-'), createdAt: now.toISOString(), createdAtLocal: formatOrderLocalDateTime(now), page: location.pathname, language: lang, ...data, privacyConsent: Boolean(form.privacyConsent?.checked) };
      submit.disabled = true;
      status.className = 'sigel-order-status is-ok';
      status.textContent = form.dataset.sending || '';
      try {
        await postToBackend(payload);
        form.reset();
        status.textContent = form.dataset.done || '';
        track('generate_lead', { lead_source: `inquiry_${form.dataset.inquiry}` });
      } catch (error) {
        console.error('Inquiry not accepted by backend:', error);
        status.className = 'sigel-order-status is-bad';
        status.innerHTML = `${orderEsc(form.dataset.error || '')} <a href="mailto:${orderEsc(site.email)}">${orderEsc(site.email)}</a>`;
        track('inquiry_error', { error: String(error.message || error).slice(0, 90) });
      } finally {
        submit.disabled = false;
      }
    });
  });

  // Demo report downloads
  $$('a[href$=".pdf"]').forEach((a) => a.addEventListener('click', () => {
    track('demo_report_click', { file: a.getAttribute('href'), cta_source: a.dataset.track || a.closest('section, footer')?.id || 'link' });
  }));

  // Cookie consent: GA4 and (if configured in site.yaml) advertising pixels load only after "accept".
  // Enabling pixels changes the consent key, so visitors who accepted analytics only are asked again.
  const cookieBar = $('#cookieBar');
  const adsEnabled = Boolean(site.linkedinPartnerId || site.metaPixelId);
  const consentKey = adsEnabled ? 'sigel_cookie_consent_v2_ads' : 'sigel_cookie_consent_v1';
  const gaId = site.gaId || '';
  const storage = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch {} }
  };
  function loadScript(src) {
    const script = doc.createElement('script');
    script.async = true;
    script.src = src;
    doc.head.appendChild(script);
  }

  function loadGA() {
    if (!gaId || window.__sigelGaLoaded) return;
    window.__sigelGaLoaded = true;
    window.dataLayer = window.dataLayer || [];
    function gtag(){ window.dataLayer.push(arguments); }
    window.gtag = gtag;
    gtag('js', new Date());
    gtag('config', gaId, { anonymize_ip: true });
    loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`);
  }

  function loadAdPixels() {
    if (window.__sigelAdsLoaded) return;
    window.__sigelAdsLoaded = true;
    if (site.linkedinPartnerId) {
      window._linkedin_partner_id = site.linkedinPartnerId;
      window._linkedin_data_partner_ids = [site.linkedinPartnerId];
      loadScript('https://snap.licdn.com/li.lms-analytics/insight.min.js');
    }
    if (site.metaPixelId) {
      const fbq = window.fbq = function () { fbq.callMethod ? fbq.callMethod.apply(fbq, arguments) : fbq.queue.push(arguments); };
      fbq.push = fbq; fbq.loaded = true; fbq.version = '2.0'; fbq.queue = [];
      window._fbq = fbq;
      loadScript('https://connect.facebook.net/en_US/fbevents.js');
      fbq('init', site.metaPixelId);
      fbq('track', 'PageView');
    }
  }

  function grantConsent() {
    loadGA();
    if (adsEnabled) loadAdPixels();
  }

  const savedConsent = storage.get(consentKey);
  // One overlay at a time: the language offer waits until the cookie choice is made.
  const cookiePending = !savedConsent && !!cookieBar;
  if (savedConsent === 'accepted') {
    grantConsent();
  } else if (cookiePending) {
    cookieBar.hidden = false;
  }

  // Withdrawing consent must be as easy as giving it (GDPR art. 7(3)): drop analytics cookies and reload without GA.
  function revokeConsent() {
    const host = location.hostname.replace(/^www\./, '');
    doc.cookie.split(';').map((c) => c.split('=')[0].trim()).filter((n) => /^(_ga|_gid|_gat)/.test(n)).forEach((name) => {
      [host, `.${host}`, ''].forEach((domain) => {
        doc.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`;
      });
    });
    location.reload();
  }

  $$('[data-cookie-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const choice = btn.getAttribute('data-cookie-choice');
      const wasAccepted = storage.get(consentKey) === 'accepted';
      storage.set(consentKey, choice === 'accept' ? 'accepted' : 'denied');
      if (cookieBar) cookieBar.hidden = true;
      if (choice === 'accept') grantConsent();
      else if (wasAccepted || window.__sigelGaLoaded || window.__sigelAdsLoaded) { revokeConsent(); return; }
      offerLanguage();
    });
  });

  $$('[data-cookie-settings]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!cookieBar) return;
      $('.lang-offer')?.remove();
      cookieBar.hidden = false;
      $('[data-cookie-choice="deny"]', cookieBar)?.focus();
    });
  });

  // Language offer: if the browser prefers another site language that this page exists in,
  // show a small dismissible bar. No automatic redirect (bad for SEO and for people who chose a language).
  const offerKey = 'sigel_lang_offer_dismissed';
  function offerLanguage() {
    if (!site.langOffer || storage.get(offerKey) || $('.lang-offer')) return;
    const preferred = (navigator.languages || [navigator.language || ''])
      .map((code) => String(code).toLowerCase().split('-')[0])
      .find((code) => site.langOffer[code]);
    if (!preferred || preferred === lang) return;
    const link = $(`.lang-switch a[hreflang="${preferred}"]`);
    if (!link) return;
    const copy = site.langOffer[preferred];
    const bar = doc.createElement('div');
    bar.className = 'lang-offer';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', copy.text);
    bar.lang = preferred;
    bar.innerHTML = `<span></span><a class="btn btn-primary btn-small"></a><button class="lang-offer-close" type="button">×</button>`;
    $('span', bar).textContent = copy.text;
    const yes = $('a', bar);
    yes.href = link.getAttribute('href');
    yes.textContent = copy.yes;
    const close = $('button', bar);
    close.setAttribute('aria-label', copy.close);
    const dismiss = () => { storage.set(offerKey, '1'); bar.remove(); };
    yes.addEventListener('click', () => { storage.set(offerKey, '1'); track('lang_offer_accept', { to: preferred }); });
    close.addEventListener('click', dismiss);
    body.appendChild(bar);
    track('lang_offer_shown', { to: preferred });
  }
  if (!cookiePending) offerLanguage();
})();

/* Case studies: type filter, before/after slider, active contents link */
(() => {
  const chips = document.querySelectorAll('[data-case-filter]');
  if (chips.length) {
    const cards = document.querySelectorAll('[data-case-type]');
    chips.forEach((chip) => chip.addEventListener('click', () => {
      const type = chip.dataset.caseFilter;
      chips.forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
      cards.forEach((card) => {
        const show = type === 'all' || card.dataset.caseType === type;
        card.hidden = !show;
        if (show) card.classList.add('visible');
      });
    }));
  }
  document.querySelectorAll('.case-compare').forEach((box) => {
    const range = box.querySelector('.case-compare-range');
    const set = () => box.style.setProperty('--pos', range.value + '%');
    range.addEventListener('input', set);
    set();
  });
  const links = [...document.querySelectorAll('.case-toc a')];
  if (links.length && 'IntersectionObserver' in window) {
    const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        links.forEach((a) => a.classList.remove('is-active'));
        const a = byId.get(e.target.id);
        if (a) a.classList.add('is-active');
      });
    }, { rootMargin: '-35% 0px -55% 0px' });
    byId.forEach((_, id) => { const el = document.getElementById(id); if (el) io.observe(el); });
  }
})();

/* Case study gallery lightbox */
(() => {
  const dlg = document.querySelector('.case-lb');
  const links = [...document.querySelectorAll('[data-lb]')];
  if (!dlg || !links.length || typeof dlg.showModal !== 'function') return;
  const img = dlg.querySelector('.case-lb-img');
  const count = dlg.querySelector('.case-lb-count');
  const prev = dlg.querySelector('.is-prev');
  const next = dlg.querySelector('.is-next');
  let i = 0;
  const show = (n) => {
    i = Math.max(0, Math.min(links.length - 1, n));
    img.src = links[i].getAttribute('href');
    img.alt = links[i].querySelector('img')?.alt || '';
    count.textContent = (i + 1) + ' / ' + links.length;
    prev.disabled = i === 0;
    next.disabled = i === links.length - 1;
  };
  const close = () => { dlg.close(); };
  links.forEach((a, n) => a.addEventListener('click', (e) => {
    e.preventDefault();
    show(n);
    dlg.showModal();
    document.body.classList.add('lb-open');
  }));
  dlg.addEventListener('close', () => {
    document.body.classList.remove('lb-open');
    links[i].focus({ preventScroll: true });
  });
  dlg.querySelectorAll('[data-lb-step]').forEach((b) => b.addEventListener('click', () => show(i + Number(b.dataset.lbStep))));
  dlg.querySelector('[data-lb-close]').addEventListener('click', close);
  dlg.querySelector('.case-lb-stage').addEventListener('click', (e) => { if (e.target === e.currentTarget) close(); });
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(i - 1);
    if (e.key === 'ArrowRight') show(i + 1);
  });
  let x0 = null, y0 = null;
  dlg.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { x0 = null; return; }
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
  }, { passive: true });
  dlg.addEventListener('touchend', (e) => {
    if (x0 === null || (window.visualViewport && window.visualViewport.scale > 1.05)) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) show(i + (dx < 0 ? 1 : -1));
    x0 = null;
  });
})();

// Homepage case studies: native horizontal scrolling with snap (the browser handles the swipe),
// endless in both directions. A copy of the last study sits before the first and a copy of the
// first after the last; once scrolling stops on a copy, the position jumps to the real study.
// The block height follows the visible study, but only when scrolling has stopped, because
// resizing the scroller mid-swipe makes iOS Safari abandon the snap halfway.
document.querySelectorAll('[data-hc]').forEach((root) => {
  const track = root.querySelector('.hc-track');
  const rail = root.querySelector('.hc-rail');
  const real = Array.from(rail.children);
  const n = real.length;
  const tabs = Array.from(root.querySelectorAll('[data-hc-go]'));
  const arrows = Array.from(root.querySelectorAll('[data-hc-step]'));
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const copy = (el) => {
    const c = el.cloneNode(true);
    c.removeAttribute('id'); c.removeAttribute('role'); c.setAttribute('aria-hidden', 'true');
    c.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    c.querySelectorAll('a, button').forEach((x) => x.setAttribute('tabindex', '-1'));
    c.querySelectorAll('.reveal').forEach((x) => x.classList.add('visible'));
    return c;
  };
  rail.insertBefore(copy(real[n - 1]), real[0]);
  rail.appendChild(copy(real[0]));
  const all = Array.from(rail.children); // [copy of last, ...real, copy of first]
  const w = () => track.clientWidth;
  const at = () => Math.round(track.scrollLeft / Math.max(1, w())); // index in `all`
  let pos = 1;
  const cur = () => (pos - 1 + n) % n;
  const fit = () => { track.style.height = all[pos].offsetHeight + 'px'; };
  const jump = (p) => {
    track.classList.add('no-snap');
    track.scrollLeft = p * w();
    void track.offsetWidth;
    track.classList.remove('no-snap');
    pos = p;
  };
  const sync = () => {
    const c = cur();
    tabs.forEach((t, i) => t.setAttribute('aria-selected', i === c ? 'true' : 'false'));
    real.forEach((s, i) => s.setAttribute('aria-hidden', i === c ? 'false' : 'true'));
    const tab = tabs[c];
    if (tab) tab.parentElement.scrollTo({ left: tab.offsetLeft - 4, behavior: reduce ? 'auto' : 'smooth' });
  };
  // Called once scrolling has stopped.
  const settle = () => {
    let p = at();
    if (p === 0) { jump(n); p = n; } else if (p === n + 1) { jump(1); p = 1; }
    pos = p; sync(); fit();
  };
  let timer = 0;
  track.addEventListener('scroll', () => {
    clearTimeout(timer);
    timer = setTimeout(settle, 120);
    const p = at(); // tabs follow the finger already while scrolling
    if (p !== pos && p >= 0 && p <= n + 1) { pos = p; sync(); }
  }, { passive: true });
  const to = (p) => track.scrollTo({ left: p * w(), behavior: reduce ? 'auto' : 'smooth' });
  tabs.forEach((t) => t.addEventListener('click', () => to(+t.dataset.hcGo + 1)));
  arrows.forEach((a) => { a.disabled = false; a.addEventListener('click', () => { const p = at(); to(p + +a.dataset.hcStep); }); });
  root.addEventListener('keydown', (e) => {
    if (!e.target.closest('.hc-tabs, .hc-arrows')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); to(at() + (e.key === 'ArrowRight' ? 1 : -1)); }
  });
  window.addEventListener('resize', () => { jump(pos); fit(); });
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(settle, 120); });
    real.forEach((s) => ro.observe(s));
  }
  jump(1); sync(); fit();
});

// Homepage FAQ on phones: each group (01 Služba …) collapses to one row and opens on tap.
// Questions and answers stay in the HTML (and in FAQPage JSON-LD); only their display changes.
(() => {
  const sec = document.querySelector('.sec-faq');
  const list = sec?.querySelector('.faq-list');
  if (!list) return;
  const mq = window.matchMedia('(max-width: 760px)');
  const groups = Array.from(list.querySelectorAll('.faq-group'));
  sec.classList.add('faq-acc');
  const setOpen = (g, open) => {
    g.classList.toggle('is-open', open);
    g.querySelector('.faq-group-title')?.setAttribute('aria-expanded', String(open));
  };
  const sync = () => groups.forEach((g) => {
    const t = g.querySelector('.faq-group-title');
    if (!t) return;
    if (mq.matches) { t.setAttribute('role', 'button'); t.tabIndex = 0; t.setAttribute('aria-expanded', String(g.classList.contains('is-open'))); }
    else { t.removeAttribute('role'); t.removeAttribute('tabindex'); t.removeAttribute('aria-expanded'); }
  });
  groups.forEach((g) => {
    const t = g.querySelector('.faq-group-title');
    if (!t) return;
    const count = document.createElement('em');
    count.className = 'faq-count';
    count.textContent = g.querySelectorAll('details').length;
    t.appendChild(count);
    t.addEventListener('click', () => { if (mq.matches) setOpen(g, !g.classList.contains('is-open')); });
    t.addEventListener('keydown', (e) => {
      if (mq.matches && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpen(g, !g.classList.contains('is-open')); }
    });
  });
  sec.querySelectorAll('.faq-nav a[href^="#faq-"]').forEach((a) => a.addEventListener('click', () => {
    const g = document.querySelector(a.getAttribute('href'));
    if (g && mq.matches) setOpen(g, true);
  }));
  if (location.hash.startsWith('#faq-')) { const g = document.querySelector(location.hash); if (g) setOpen(g, true); }
  mq.addEventListener?.('change', sync);
  sync();
})();

/* Newsletter sign-up (end of guides and studies): one row per e-mail in the private sheet via Apps Script.
   POST as text/plain like the order form (a CORS simple request); the backend only appends, never reads out. */
(() => {
  const boxes = document.querySelectorAll('[data-newsletter]');
  if (!boxes.length) return;
  let endpoint = '';
  try { endpoint = JSON.parse(document.getElementById('siteData').textContent).endpoint || ''; } catch (_) {}
  const valid = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
  boxes.forEach((box) => {
    const form = box.querySelector('form');
    const input = form.querySelector('input[name="email"]');
    const btn = form.querySelector('button[type="submit"]');
    const status = box.querySelector('[data-nl-status]');
    const consent = box.querySelector('[data-nl-consent]');
    const say = (msg, isError) => { status.textContent = msg; status.classList.toggle('is-error', !!isError); };
    input.addEventListener('input', () => { input.setAttribute('aria-invalid', 'false'); if (status.classList.contains('is-error')) say('', false); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = input.value.trim();
      if (!valid(email)) { input.setAttribute('aria-invalid', 'true'); say(box.dataset.msgInvalid, true); input.focus(); return; }
      if (!endpoint) { say(box.dataset.msgError, true); return; }
      const label = btn.textContent;
      btn.disabled = true; btn.textContent = box.dataset.msgSending;
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            kind: 'newsletter',
            email,
            lang: document.documentElement.lang || '',
            page: location.pathname,
            source: box.dataset.nlSource || '',
            consentText: consent ? consent.textContent.trim() : '',
            website_extra: form.querySelector('input[name="website_extra"]')?.value || ''
          })
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || 'failed');
        box.classList.add('is-done');
        say(data.already ? box.dataset.msgAlready : box.dataset.msgOk, false);
        if (typeof window.gtag === 'function') window.gtag('event', 'newsletter_signup', { cta_source: box.dataset.nlSource || '' });
      } catch (_) {
        say(box.dataset.msgError, true);
      } finally {
        btn.disabled = false; btn.textContent = label;
      }
    });
  });
})();

