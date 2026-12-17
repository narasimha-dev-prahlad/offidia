// ---- App logo (yellow spiral notebook) --------------------------------------------
// Source: user-provided yellow spiral-notebook artwork. resources/app-icon.svg is the master copy
// (the same shapes inline below, in the splash in src/index.html and in the doc.json emoji-offidia asset;
// Android launcher/splash icons are generated from the master). Used for the tab icon (favicon), shown
// when there is no page icon and no doc icon, and drawn wherever the default doc icon (DOC_ICON_DEFAULT) renders.
const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="84 66 354 384"><defs><linearGradient id="g" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="#FFEA4D"/><stop offset="1" stop-color="#FFC400"/></linearGradient></defs><rect x="132" y="88" width="284" height="340" rx="24" fill="url(#g)"/><rect x="196" y="134" width="168" height="50" rx="14" fill="#FFBE3C"/><rect x="162" y="380" width="224" height="20" rx="10" fill="#F7DEEF"/><g fill="none" stroke="#C9C9D4" stroke-width="17" stroke-linecap="round"><path d="M140 124 A26 26 0 1 0 140 176"/><path d="M140 192 A26 26 0 1 0 140 244"/><path d="M140 260 A26 26 0 1 0 140 312"/><path d="M140 328 A26 26 0 1 0 140 380"/></g></svg>`
const APP_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#191919"/><rect x="140" y="128" width="72" height="256" fill="#ffffff"/><rect x="300" y="128" width="72" height="256" fill="#ffffff"/><polygon points="140,128 212,128 372,384 300,384" fill="#E8751A"/></svg>`
function appIconUrl() {
  return 'data:image/svg+xml,' + encodeURIComponent(APP_ICON_SVG)
}
function logoFaviconUrl() {
  return 'data:image/svg+xml,' + encodeURIComponent(LOGO_SVG)
}
/** Doc-icon slot (sidebar workspace icon, notebook list): the default doc icon value renders as the app logo; any other value uses the normal icon rendering (a user-picked 📒 page icon stays an emoji) */
function docIconNode(icon) {
  return icon === DOC_ICON_DEFAULT ? logoIconNode() : iconNode(icon)
}
/** Inline <img> of the app logo, sized by the .icon-img rules of the slot it lands in */
function logoIconNode() {
  return h('img', { class: 'icon-img', src: logoFaviconUrl(), alt: '', draggable: 'false', referrerpolicy: 'no-referrer' })
}
// Skeleton tab-icon slot (<link rel="icon">) gets the logo. If a page icon or doc icon exists, updateFavicon swaps it per case; if neither, fall back to this logo.
{ const link = document.querySelector('link[rel="icon"]'); if (link) link.setAttribute('href', appIconUrl()) }
