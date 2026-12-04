async function ensureContinuityBookmark(browserApi, url, title, requireExisting) {
  if (typeof browserApi?.findBookmarkByUrl !== 'function' || typeof browserApi?.addBookmark !== 'function') return false;
  const existing = await browserApi.findBookmarkByUrl(url);
  if (!existing?.success) return false;
  if (existing.isBookmarked) return existing.bookmark?.title === title;
  if (requireExisting) return false;
  const added = await browserApi.addBookmark({ title, url });
  return added?.success === true && added.node?.title === title && added.node?.url === url;
}

function rendererProbeExpression(url, title, requireExisting) {
  return `(${ensureContinuityBookmark.toString()})(window.electronBrowser, ${JSON.stringify(url)}, ${JSON.stringify(title)}, ${requireExisting === true})`;
}

module.exports = { ensureContinuityBookmark, rendererProbeExpression };
