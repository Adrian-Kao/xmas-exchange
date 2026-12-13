export function navigate(path:string,replace=false) {
  const url=new URL(path,location.origin);if(url.origin!==location.origin)throw new Error('External navigation is not supported.');
  const target = url.pathname+url.search+url.hash;
  if (replace) history.replaceState(null,'',target);
  else history.pushState(null,'',target);
  window.dispatchEvent(new PopStateEvent('popstate'));scrollTo(0,0);
}
