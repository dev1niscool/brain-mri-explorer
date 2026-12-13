// Shared line icons. Each button and link supplies its own accessible label.
const paths={
  play:'M7 4l13 8-13 8z',pause:'M8 5v14m8-14v14',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',close:'M5 5l14 14M5 19L19 5',
  reset:'M4 12a8 8 0 1 1 2.3 5.6M4 5v7h7',
  spin:'M12 16v5l4-3-4-3m-4 2c-4-1-6-3-6-5 0-3 4-5 10-5s10 2 10 5c0 1.6-1.3 3-3.5 4M12 3v7',
  expand:'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  contract:'M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3',
  camera:'M4 7h3l2-3h6l2 3h3a2 2 0 012 2v9a2 2 0 01-2 2H4a2 2 0 01-2-2V9a2 2 0 012-2zm12 6a4 4 0 11-8 0 4 4 0 018 0',
  copy:'M10 14a5 5 0 007 0l3-3a5 5 0 00-7-7l-2 2m3 4a5 5 0 00-7 0l-3 3a5 5 0 007 7l2-2',
  down:'M12 3v13m-5-5 5 5 5-5M4 17v3h16v-3',
  sound:'M3 10v4M7 6v12M11 3v18M15 8v8M19 6v12M23 11v2',
  stop:'M6 6h12v12H6z',right:'M4 12h16m-6-6 6 6-6 6', arrow:'M5 19 19 5M7 5h12v12',
  left:'M14 5l-7 7 7 7',next:'M10 5l7 7-7 7',swap:'M4 8h16l-4-4M20 16H4l4 4',
  jump:'M6 6v12m6-12 6 6-6 6',check:'M4 12l5 5L20 6',
  brain:'M7 5q0-3 3-3l2 2 2-2q3 0 3 3 4 0 3 5 4 6-1 7 0 5-4 5l-3-2-3 2q-4 0-4-5-5-1-1-7-1-5 3-5M12 4v16M4 10l4 2m12-2-4 2',
  scan:'M3 8V4h5m8 0h5v4m0 8v4h-5m-8 0H3v-4M2 12h20M7 9q1-3 5-3t5 3M7 15q1 3 5 3t5-3',
  drag:'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3',
  globe:'M21 12a9 9 0 11-18 0 9 9 0 1118 0zM3 12h18M12 3q8 9 0 18-8-9 0-18',
  focus:'M4 12a8 8 0 1116 0 8 8 0 01-16 0M12 2v6m0 8v6M2 12h6m8 0h6',
  help:'M12 11v6m0-10v.2M21 12a9 9 0 11-18 0 9 9 0 1118 0z',
  crop:'M6 2v16h16M2 6h16v16M12 12l9-9',
  star:'M12 2q0 10 10 10-10 0-10 10 0-10-10-10Q12 12 12 2z',
  book:'M12 6v14Q8 17 2 18V4q7-1 10 2 3-3 10-2v14q-6-1-10 2',
  cube:'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',
  eye:'M2 12q10-15 20 0-10 15-20 0M15 12a3 3 0 11-6 0 3 3 0 116 0',
  pin:'M12 22C10 18 4 14 4 9a8 8 0 0116 0c0 5-6 9-8 13ZM14.5 9a2.5 2.5 0 11-5 0 2.5 2.5 0 115 0',
  search:'M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 1113 0ZM15 15l6 6'
};
export const icon=name=>`<svg class="ui-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${['play','stop'].includes(name)?'currentColor':'none'}" stroke="currentColor" stroke-width="${name==='pause'?3:1.7}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${paths[name]}"/></svg>`;
export const action=(key,label,glyph=key,pressed)=>`<button type="button" class="tool-key" aria-label="${label}" data-action="${key}" data-tip="${label}" ${pressed==null?'':'aria-pressed="'+pressed+'"'}>${icon(glyph)}</button>`;
export const call=(key,label,glyph,style='')=>`<button type="button" class="studio-action ${style}" data-action="${key}">${icon(glyph)}<span>${label}</span></button>`;
export const segment=(name,label,items)=>`<div class="studio-switch" role="group" aria-label="${label}">
  ${items.map(([value,text])=>`<button type="button" data-set="${name}" data-value="${value}" aria-pressed="false">${text}</button>`).join('')}
</div>`;
export function announce(text){
  const toast=document.querySelector('#toast');
  clearTimeout(announce.timer); toast.textContent=text; toast.hidden=false;
  announce.timer=setTimeout(()=>toast.hidden=true,2500);
}
