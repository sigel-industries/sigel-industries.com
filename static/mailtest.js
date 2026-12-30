// Free e-mail protection check on /spf-dkim-dmarc/: reads public DNS records
// through Google Public DNS (DNS over HTTPS). The tested domain and the four outcomes are logged by the
// order backend (?action=mailtest in apps-script/Code.gs).
// The page's CSP has to allow connect-src https://dns.google.
(() => {
  const root = document.querySelector('[data-mailtest]');
  if (!root) return;
  const form = root.querySelector('form');
  const input = form.elements.domain;
  const button = form.querySelector('button');
  const status = root.querySelector('[data-mailtest-status]');
  const result = root.querySelector('[data-mailtest-result]');
  const verdict = root.querySelector('[data-mailtest-verdict]');
  const list = root.querySelector('[data-mailtest-list]');
  const fix = root.querySelector('[data-mailtest-fix]');
  const cta = root.querySelector('[data-mailtest-cta]');
  const { endpoint } = JSON.parse(document.getElementById('siteData')?.textContent || '{}');

  // DKIM keys live under a selector chosen by the mail provider; DNS cannot list them, so we try the common ones.
  const DKIM_SELECTORS = ['google', 'selector1', 'selector2', 'default', 'zoho', 'zmail', 'k1', 's1', 's2', 'mail', 'dkim', 'protonmail'];
  const LABELS = { ok: 'V pořádku', warn: 'Pozor', bad: 'Chyba', unknown: 'Nezjištěno' };
  let checkedDomain = '';
  let prefilled = '';

  // "https://www.Firma.cz/kontakt" or "info@firma.cz" -> "firma.cz" (IDN -> punycode)
  function toDomain(value) {
    let v = value.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0];
    v = v.split('@').pop().split(':')[0].replace(/\.+$/, '');
    try { v = new URL('http://' + v).hostname.replace(/^www\./, ''); } catch { return ''; }
    return /^([a-z0-9_]([a-z0-9_-]*[a-z0-9])?\.)+[a-z][a-z0-9-]+$/.test(v) ? v : '';
  }

  async function dns(name, type) {
    const res = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`);
    if (!res.ok) throw new Error('dns ' + res.status);
    const data = await res.json();
    if (data.Status !== 0 && data.Status !== 3) throw new Error('dns status ' + data.Status);
    return data;
  }

  // TXT strings of one answer; long records can arrive as several quoted chunks
  const txt = (data) => (data.Answer || [])
    .filter((a) => a.type === 16)
    .map((a) => String(a.data).replace(/"\s+"/g, '').replace(/^"|"$/g, '').trim());

  const tag = (record, name) => (record.match(new RegExp(`(?:^|;)\\s*${name}\\s*=\\s*([^;\\s]+)`, 'i')) || [])[1]?.toLowerCase();

  async function checkSpf(records, depth = 0) {
    const spf = records.filter((r) => /^v=spf1(\s|$)/i.test(r));
    if (!spf.length) return ['bad', 'Záznam chybí. Příjemci nemají seznam serverů, které smějí za vaši doménu posílat poštu.'];
    if (spf.length > 1) return ['bad', 'Doména má víc SPF záznamů. To je neplatné a ověření selže.'];
    const all = spf[0].match(/(?:^|\s)([-~?+]?)all(?=\s|$)/i);
    if (all) {
      const q = all[1] || '+';
      if (q === '-') return ['ok', 'Ostatní servery mají být odmítnuty (-all).'];
      if (q === '~') return ['ok', 'Ostatní servery se označí jako podezřelé (~all).'];
      if (q === '?') return ['warn', 'Záznam o ostatních serverech nic neříká (?all), takže nechrání.'];
      return ['bad', 'Záznam dovoluje posílat poštu komukoli (+all).'];
    }
    const redirect = spf[0].match(/(?:^|\s)redirect=(\S+)/i);
    if (redirect && depth < 3) return checkSpf(txt(await dns(redirect[1], 'TXT')), depth + 1);
    return ['warn', 'Záznam neříká, co s ostatními servery (chybí koncovka all).'];
  }

  // DMARC of the domain, or of a parent domain (subdomains inherit its sp/p policy)
  async function checkDmarc(domain) {
    const labels = domain.split('.');
    for (let i = 0; i <= labels.length - 2; i += 1) {
      const records = txt(await dns('_dmarc.' + labels.slice(i).join('.'), 'TXT')).filter((r) => /^v=DMARC1/i.test(r));
      if (!records.length) continue;
      if (records.length > 1) return ['bad', 'Doména má víc DMARC záznamů, takže se neuplatní žádný.'];
      const policy = (i > 0 && tag(records[0], 'sp')) || tag(records[0], 'p');
      const pct = Number(tag(records[0], 'pct') ?? 100);
      if (policy === 'reject' || policy === 'quarantine') {
        const action = policy === 'reject' ? 'mají být odmítnuty' : 'mají skončit ve spamu';
        if (pct < 100) return ['warn', `Falešné zprávy ${action}, ale pravidlo platí jen pro ${pct} % z nich.`];
        return ['ok', `Falešné zprávy ${action} (p=${policy}).`];
      }
      if (policy === 'none') return ['warn', 'Jen sledování (p=none): falešné zprávy se neblokují.'];
      return ['bad', 'Záznam existuje, ale nemá platné pravidlo.'];
    }
    return ['bad', 'Záznam chybí. Podle vašich pravidel nikdo podvržený e-mail nezastaví.'];
  }

  async function checkDkim(domain) {
    const found = await Promise.all(DKIM_SELECTORS.map(async (selector) => {
      const records = txt(await dns(`${selector}._domainkey.${domain}`, 'TXT'));
      return records.some((r) => /(?:^|;)\s*p=[A-Za-z0-9+/]{40,}/.test(r)) ? selector : null;
    }));
    const selector = found.find(Boolean);
    if (selector) return ['ok', `Klíč nalezen (selektor ${selector}).`];
    return ['unknown', 'Na běžných selektorech klíč není. Nemusí to být chyba: selektor určuje poskytovatel pošty.'];
  }

  function row([state, text], title) {
    const item = document.createElement('li');
    item.dataset.state = state;
    const head = document.createElement('strong');
    head.textContent = `${title}: ${LABELS[state]}`;
    const body = document.createElement('span');
    body.textContent = text;
    item.append(head, body);
    return item;
  }

  function summary(spf, dmarc) {
    if (dmarc[0] !== 'ok') return 'Podvržený e-mail s vaší doménou v adrese zatím vaše nastavení nezastaví.';
    if (spf[0] !== 'ok') return 'DMARC blokuje, ale SPF není v pořádku. Vaše vlastní pošta může končit ve spamu.';
    return 'Ochrana před zneužitím vaší adresy je nastavená.';
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    const domain = toDomain(input.value);
    result.hidden = true;
    if (!domain) { status.textContent = 'Zadejte doménu, například vasefirma.cz.'; input.focus(); return; }
    button.disabled = true;
    status.textContent = `Čtu DNS záznamy domény ${domain}…`;
    try {
      const base = await dns(domain, 'TXT');
      if (base.Status === 3) { status.textContent = `Doména ${domain} neexistuje. Zkontrolujte překlep.`; return; }
      const [spf, dmarc, dkim] = await Promise.all([checkSpf(txt(base)), checkDmarc(domain), checkDkim(domain)]);
      const dnssec = base.AD
        ? ['ok', 'DNS odpovědi pro doménu jsou podepsané a ověřené.']
        : ['warn', 'Není zapnuté. Pravost DNS záznamů domény nejde kryptograficky ověřit.'];
      checkedDomain = domain;
      verdict.textContent = summary(spf, dmarc);
      list.replaceChildren(row(spf, 'SPF'), row(dmarc, 'DMARC'), row(dkim, 'DKIM'), row(dnssec, 'DNSSEC'));
      fix.hidden = [spf, dmarc, dnssec].every(([state]) => state === 'ok');
      status.textContent = `Výsledek pro ${domain}`;
      result.hidden = false;
      const outcome = { spf: spf[0], dmarc: dmarc[0], dkim: dkim[0], dnssec: dnssec[0] };
      // fire and forget: the visitor's result does not depend on the log
      if (endpoint) fetch(`${endpoint}?${new URLSearchParams({ action: 'mailtest', domain, ...outcome })}`, { mode: 'no-cors', keepalive: true }).catch(() => {});
      // analytics gets the outcome only, never the domain
      if (typeof window.gtag === 'function') window.gtag('event', 'mail_check', outcome);
    } catch (error) {
      console.error(error);
      status.textContent = 'DNS záznamy se nepodařilo načíst. Zkuste to prosím znovu.';
    } finally {
      button.disabled = false;
    }
  });

  // script.js opens the order window; here only the checked address is filled in
  cta.addEventListener('click', () => {
    const site = document.getElementById('orderWebsite');
    if (!site || (site.value && site.value !== prefilled)) return;
    prefilled = 'https://' + checkedDomain;
    site.value = prefilled;
    site.dispatchEvent(new Event('input', { bubbles: true }));
  });
})();
