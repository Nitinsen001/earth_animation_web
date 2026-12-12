const jpmtSite = document.getElementById('jpmt');
const jpmtHeader = jpmtSite.querySelector('.jpmt-header');
const jpmtProgress = jpmtHeader.querySelector('.jpmt-reading-progress');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const navigation = [...jpmtHeader.querySelectorAll('nav a')].map(link => ({
  link,
  section: document.querySelector(link.hash)
}));

let currentSection;
let navigationFrame;

function updateNavigation() {
  navigationFrame = undefined;
  if (jpmtSite.hidden) return;

  const siteBounds = jpmtSite.getBoundingClientRect();
  const available = siteBounds.height - innerHeight;
  const progress = available > 0 ? Math.max(0, Math.min(1, -siteBounds.top / available)) : 0;
  jpmtProgress.style.transform = `scaleX(${progress})`;

  const readingLine = jpmtHeader.getBoundingClientRect().bottom + 45;
  let active = navigation[0];
  for (const entry of navigation) {
    if (entry.section.getBoundingClientRect().top <= readingLine) active = entry;
  }
  if (progress >= .998 && available > 0) active = navigation.at(-1);
  if (active === currentSection) return;
  currentSection?.link.removeAttribute('aria-current');
  active.link.setAttribute('aria-current', 'location');
  currentSection = active;
}

function queueNavigation() {
  if (navigationFrame === undefined && !jpmtSite.hidden) {
    navigationFrame = requestAnimationFrame(updateNavigation);
  }
}

window.addEventListener('scroll', queueNavigation, {passive:true});
window.addEventListener('resize', queueNavigation);
new MutationObserver(queueNavigation).observe(jpmtSite, {attributes:true,attributeFilter:['hidden']});

const revealGroups = [
  '.jpmt-hero-grid > div', '.jpmt-app-card', '.jpmt-split > div', '.jpmt-about-photo',
  '.jpmt-values article', '.jpmt-section-intro', '.jpmt-feature-panel',
  '.jpmt-download img', '.jpmt-download > div', '.jpmt-contact > div',
  '.jpmt-form', '.jpmt-footer-grid > *'
];
const revealObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting || jpmtSite.hidden) continue;
    revealObserver.unobserve(entry.target);
    if (reduceMotion.matches) continue;
    const siblings = [...entry.target.parentElement.children];
    const delay = Math.min(siblings.indexOf(entry.target), 2) * 80;
    entry.target.animate([
      {opacity:.24,translate:'0 24px'},
      {opacity:1,translate:'0 0'}
    ], {duration:620,delay,easing:'cubic-bezier(.22,1,.36,1)',fill:'backwards'});
  }
}, {threshold:.12});

jpmtSite.querySelectorAll(revealGroups.join(',')).forEach(element => revealObserver.observe(element));

document.addEventListener('click', event => {
  const link = event.target.closest('.jpmt-site a[href^="#"], .jpmt-courtyard-link');
  if (!link || jpmtSite.hidden || reduceMotion.matches || event.defaultPrevented ||
      event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = document.getElementById(link.hash.slice(1));
  if (!target || !jpmtSite.contains(target)) return;
  event.preventDefault();
  if (location.hash !== link.hash) history.pushState(null, '', link.hash);
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
  target.focus({preventScroll:true});
  target.scrollIntoView({behavior:'smooth',block:'start'});
});



const tabs = [...document.querySelectorAll('.jpmt-tabs [role="tab"]')];

function activateTab(tab) {
  if (tab.getAttribute('aria-selected') === 'true') return;
  for (const item of tabs) {
    const selected = item === tab;
    item.setAttribute('aria-selected', String(selected));
    item.tabIndex = selected ? 0 : -1;
    document.getElementById(item.getAttribute('aria-controls')).hidden = !selected;
  }
  if (!reduceMotion.matches) {
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    panel.getAnimations().forEach(animation => animation.cancel());
    panel.animate([{opacity:.35,translate:'0 8px'},{opacity:1,translate:'0 0'}],
      {duration:260,easing:'ease-out'});
  }
  queueNavigation();
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => activateTab(tab));
  tab.addEventListener('keydown', event => {
    const destinations = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1
    };
    if (!Object.hasOwn(destinations, event.key)) return;
    event.preventDefault();
    const next = tabs[destinations[event.key]];
    activateTab(next);
    next.focus();
  });
});

document.getElementById('jpmt-contact-form').addEventListener('submit', event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const subject = encodeURIComponent(form.get('subject'));
  const body = encodeURIComponent(`Name: ${form.get('name')}\nEmail: ${form.get('email')}\n\n${form.get('message')}`);
  window.location.href = `mailto:jainprabuddhmanch@gmail.com?subject=${subject}&body=${body}`;
});
