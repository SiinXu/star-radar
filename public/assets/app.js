(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const track = (e, p) => { try { window.ievt && window.ievt(e, p || {}); } catch (x) {} };
  const main = $('#main'), grid = $('#grid'), L = location.pathname.split('/')[1];
  // theme
  $('.theme')?.addEventListener('click', () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('sr_theme', t) } catch (e) {} track('theme_switch', { t }); });
  $$('.lang a[data-lang]').forEach(a => a.addEventListener('click', () => { document.cookie = 'sr_lang=' + a.dataset.lang + ';path=/;max-age=31536000;samesite=lax'; }));
  // relative time
  const tickAgo = () => $$('time.ago').forEach(t => { const n = Math.max(0, Math.round((Date.now() - Date.parse(t.getAttribute('datetime'))) / 60000)); t.textContent = t.dataset.tpl.replace('{n}', n); });
  tickAgo(); setInterval(tickAgo, 30000);
  // masonry
  const mz = () => { if (!grid) return; grid.classList.add('mz'); const row = 4; $$('.card', grid).forEach(c => { if (c.hidden) return; c.style.gridRowEnd = 'auto'; const h = c.getBoundingClientRect().height + 16; c.style.gridRowEnd = 'span ' + Math.ceil(h / row); }); };
  let rq; const remz = () => { cancelAnimationFrame(rq); rq = requestAnimationFrame(mz); };
  if (grid) { remz(); addEventListener('resize', remz); $$('img', grid).forEach(i => i.complete || i.addEventListener('load', remz, { once: true })); document.fonts && document.fonts.ready.then(remz); }
  // filters
  const st = { p: main?.dataset.period || '24h', cat: '', lang: '', q: '' };
  const apply = (push) => {
    if (!grid) return;
    main.dataset.period = st.p;
    const cards = $$('.card', grid).sort((a, b) => +b.dataset['s' + (st.p === '7d' ? '7' : '24')] - +a.dataset['s' + (st.p === '7d' ? '7' : '24')]);
    let n = 0;
    let shown = 0; const lim = grid.classList.contains('clip') && !st.cat && !st.lang && !st.q ? 36 : 1e9;
    cards.forEach(c => { grid.appendChild(c); const ok = (!st.cat || c.dataset.cat === st.cat) && (!st.lang || c.dataset.lang === st.lang) && (!st.q || c.dataset.q.includes(st.q)); c.hidden = !ok; const rk = $('.rk', c); rk.textContent = String(st.p === '7d' ? rk.dataset.r7 : rk.dataset.r24).padStart(2, '0'); if (ok) n++; c.classList.toggle('over', ok && ++shown > lim); });
    $('#empty').hidden = n > 0;
    $$('.seg a').forEach(a => a.toggleAttribute('aria-current', a.dataset.p === st.p));
    $$('.chips button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cat === st.cat)));
    if (push !== false) { const u = new URL(location); st.p === '24h' ? u.searchParams.delete('p') : u.searchParams.set('p', st.p); st.cat ? u.searchParams.set('cat', st.cat) : u.searchParams.delete('cat'); st.lang ? u.searchParams.set('lang', st.lang) : u.searchParams.delete('lang'); history.replaceState(history.state, '', u); }
    remz();
  };
  $('#more')?.addEventListener('click', e => { grid.classList.remove('clip'); e.target.closest('.more').remove(); apply(false); track('filter', { more: 1 }); });
  $$('.seg a').forEach(a => a.addEventListener('click', e => { e.preventDefault(); st.p = a.dataset.p; apply(); track('filter', { p: st.p }); }));
  $$('.chips button').forEach(b => b.addEventListener('click', () => { st.cat = b.dataset.cat; apply(); track('filter', { cat: st.cat }); }));
  $('#flang')?.addEventListener('change', e => { st.lang = e.target.value; apply(); });
  let qt; $('#fq')?.addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { st.q = e.target.value.trim().toLowerCase(); apply(); }, 120); });
  apply(false);
  { const u = new URL(location); const c = u.searchParams.get('cat'), lg = u.searchParams.get('lang'); if (c || lg) { st.cat = c || ''; st.lang = lg || ''; if ($('#flang')) $('#flang').value = st.lang; apply(false); } }
  $$('.gtile').forEach(a => a.addEventListener('click', e => { if (!grid) return; e.preventDefault(); st.cat = a.dataset.gcat; apply(); track('filter', { cat: st.cat, from: 'group' }); $('#board').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }));
  // top bar + reveal
  const top = $('.top'), hero = $('.hero');
  const onScroll = () => top && top.classList.toggle('solid', !hero || scrollY > hero.offsetHeight - 80);
  onScroll(); addEventListener('scroll', onScroll, { passive: true });
  if ('IntersectionObserver' in window) { const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -8% 0px' }); $$('.rv').forEach(el => io.observe(el)); } else $$('.rv').forEach(el => el.classList.add('in'));
  // copy
  const copy = async (txt, btn) => { try { await navigator.clipboard.writeText(txt); const o = btn.textContent; btn.textContent = btn.dataset.done || 'OK'; setTimeout(() => btn.textContent = o, 1400); } catch (e) {} };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-copy]'); if (b) { e.stopPropagation(); copy($(b.dataset.copy).textContent, b); track('copy', {}); }
    const l = e.target.closest('[data-copy-link]'); if (l) { e.stopPropagation(); copy(location.origin + l.dataset.copyLink, l); track('share', {}); }
  });
  // modal
  const dlg = $('#dlg'), body = $('#dbody'); let lastFocus = null, openRepo = null;
  const close = (fromPop) => { if (!dlg?.open) return; dlg.close(); };
  async function open(repo, opts = {}) {
    if (!dlg) return;
    lastFocus = opts.focus || document.activeElement;
    body.innerHTML = '<p class="pending" style="padding:40px 0">…</p>';
    if (!dlg.open) dlg.showModal();
    document.body.classList.add('lock');
    openRepo = repo;
    if (!opts.fromUrl) { const u = new URL(location); u.searchParams.set('repo', repo); history.pushState({ repo }, '', u); }
    track('preview_open', { repo });
    try { const r = await fetch('/' + L + '/r/' + repo + '/?frag=1'); body.innerHTML = r.ok ? await r.text() : '<p>404</p>'; } catch (e) { body.innerHTML = '<p>—</p>'; }
    $('.x', dlg).focus();
  }
  if (dlg) {
    dlg.addEventListener('close', () => {
      document.body.classList.remove('lock');
      const u = new URL(location);
      if (u.searchParams.has('repo')) { if (history.state && history.state.repo) history.back(); else { u.searchParams.delete('repo'); history.replaceState(null, '', u); } }
      openRepo = null; lastFocus && lastFocus.focus && lastFocus.focus({ preventScroll: true });
    });
    dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
    addEventListener('popstate', () => { const r = new URL(location).searchParams.get('repo'); if (!r && dlg.open) { history.replaceState(null, '', location.href); dlg.close(); } else if (r && !dlg.open) open(r, { fromUrl: true }); });
  }
  document.addEventListener('click', e => {
      const card = e.target.closest('.card,.feat,.rising li'); if (!card || !dlg || e.target.closest('a[href^="http"]')) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
      e.preventDefault(); track('card_click', { repo: card.dataset.repo }); open(card.dataset.repo, { focus: $('.stretch', card) });
    });
  if (grid) {
    grid.addEventListener('keydown', e => { if ((e.key === ' ') && e.target.classList.contains('stretch')) { e.preventDefault(); e.target.click(); } });
  }
  const r0 = new URL(location).searchParams.get('repo'); if (r0 && dlg) { history.replaceState(null, '', location.href); open(r0, { fromUrl: true }); }
  document.addEventListener('click', e => { const a = e.target.closest('a[data-out]'); if (a) track('outbound_click', { to: a.dataset.out }); });
})();
