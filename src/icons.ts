// Original Pixel Compare glyphs. Draw at 16 CSS pixels with a half-pixel
// inset for the fine outlines. All shapes are local, including the 1:1 label.
const page = '<path fill="#fff" d="M5.5 4.5h6l3 3v7h-9z"/><path fill="#bbd9f3" d="M11.5 4.5v3h3"/>'
const pages = '<path fill="#d4e8f9" d="M1.5 1.5h8v3h-4v7h-4z"/>' + page
const badge = '<circle cx="8" cy="8" r="6.5" fill="#397ec2" stroke="#215882"/>'
const tile = '<rect x="1.5" y="1.5" width="9" height="9" rx="1" fill="#55cddd"/>'
const lens = '<path d="m10 10 4.5 4.5" stroke-width="2.5"/>' +
    '<circle cx="6.5" cy="6.5" r="5" fill="#e9f6ff" stroke-width="1.3"/>' +
    '<path d="M4 6.5h5" stroke-width="1.6"/>'
const mirror = '<path d="M8 1v14" stroke-dasharray="2 2"/>' +
    '<path d="M5.5 3.5v9h-5z" fill="#79b9ec"/><path d="M10.5 3.5v9h5z" fill="#fff"/>'

const glyphs = {
    Home: '<path fill="#ffe1a0" d="M2.5 7 8 2l5.5 5v7.5h-4v-5h-3v5h-4z"/>' +
        '<path d="m1 8 7-6.5L15 8" stroke="#995b28" stroke-width="1.8"/>',
    NewCompare: '<path d="M3 8h10M8 3v10" stroke-width="2"/>',
    CloseTab: '<path d="m4 4 8 8m0-8-8 8" stroke="#586675" stroke-width="2"/>',
    CopyLeft: page + '<path fill="#ffd56b" d="M6.5 5 1 9.5 6.5 14v-3h5V8h-5z"/>',
    CopyRight: '<g transform="translate(16 0) scale(-1 1)">' + page +
        '</g><path fill="#ffd56b" d="M9.5 5 15 9.5 9.5 14v-3h-5V8h5z"/>',
    CopyDiff: pages + '<path d="M7.5 9.5h5m-5 2.5h3" stroke="#3577ad" stroke-width="1.4"/>',
    SaveDiff: '<path fill="#679bd3" d="M1.5 1.5h10l3 3v10h-13z"/>' +
        '<path fill="#fff" d="M4.5 1.5h6v4h-6zm-1 13v-6h9v6"/><path d="M8.5 2v2M6 11h4"/>',
    Help: badge + '<path d="M5.7 6a2.35 2.1 0 1 1 3.6 1.7Q8 8.4 8 9.3M8 12v.1" stroke="#fff" stroke-width="1.65"/>',
    About: badge + '<path d="M8 4.2v5.1M8 12v.1" stroke="#fff" stroke-width="1.65"/>',
    Tol: tile + '<circle cx="10" cy="10" r="4.7" fill="#ff474f"/>' +
        '<rect x="8.5" y="8.5" width="3" height="3" stroke="#fff"/>',
    Range: tile + '<path fill="#87d45d" d="M5.5 14.5v-5h3v-2h3v-2h3v9z"/>' +
        '<path d="M9 10h2v4H9z" fill="#ffda55" stroke="none"/><path d="M12 8h2v6h-2z" fill="#ef7145" stroke="none"/>',
    Blend: tile + '<circle cx="10" cy="10" r="4.7" fill="#9674fa" fill-opacity=".78"/>' +
        '<path d="M5.5 10.5h5v-5" stroke="#454b99"/>',
    Info: badge + '<path d="M8 4.3v.2M7 7.6h1v4M6.7 11.7h2.6" stroke="#fff" stroke-width="1.65"/>',
    Swap: '<path d="M2 5h12m-2.8-2.8L14 5l-2.8 2.8M14 11H2m2.8 2.8L2 11l2.8-2.8" stroke-width="1.6"/>',
    AutoReload: '<path d="M13.5 6a5.8 5.8 0 0 0-10-2L2 6m0-4v4h4m-3.5 4a5.8 5.8 0 0 0 10 2l1.5-2m0 4v-4h-4" stroke-width="1.55"/>',
    ZoomIn: lens + '<path d="M6.5 4v5" stroke-width="1.6"/>',
    ZoomOut: lens,
    actual: '<path d="M2 5.5 4 4v8m-2 0h4m4-6.5 2-1.5v8m-2 0h4M8 6.5v.1M8 9.5v.1" stroke-width="1.7"/>',
    fit: '<path d="M5.5 2H2v3.5m8.5-3.5H14v3.5M2 10.5V14h3.5m5 0H14v-3.5" stroke-width="1.6"/>' +
        '<rect x="4.5" y="5.5" width="7" height="5" fill="#aed7f5"/>',
    FlipH: mirror,
    FlipV: '<g transform="rotate(90 8 8)">' + mirror + '</g>',
    folder: '<path fill="#edac3c" d="M1.5 13.5v-11h5l2 2h5v9z"/>' +
        '<path fill="#ffe291" d="m1.5 13.5 2-7h12l-2 7z"/>',
    gray: '<path d="M1.5 2.5h13v11h-13z" fill="#fff"/><path d="M2 3h4v10H2z" stroke="none" fill="#444"/>' +
        '<path d="M6 3h4v10H6z" stroke="none" fill="#999"/>',
    toggle: '<path fill="#69cddd" d="M1.5 2.5h5v11h-5z"/><path fill="#ad91f5" d="M9.5 2.5h5v11h-5z"/>' +
        '<path d="M4 8h8M6 6 4 8l2 2m4-4 2 2-2 2" stroke-width="1.4"/>',
    session: '<rect x="1.5" y="2.5" width="13" height="11" rx="1" fill="#fff"/>' +
        '<path d="M8 3v10"/><path d="M2 12 5 7l2.5 5zm6.5 0 3-7 2.5 7z" fill="#398bc4" stroke="none"/>',
    locked: '<path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" stroke-width="1.6"/>' +
        '<rect x="2.5" y="6.5" width="11" height="8" rx="1.5" fill="#ffda77"/><path d="M8 9.5v2" stroke-width="2"/>',
}

export function icon(name:keyof typeof glyphs) {
    return '<svg class="glyph" aria-hidden="true" focusable="false" viewBox="0 0 16 16" ' +
        'fill="none" stroke="#293e54" stroke-linecap="round" stroke-linejoin="round">' + glyphs[name] + '</svg>'
}
