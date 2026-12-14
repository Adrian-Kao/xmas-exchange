import express from 'express';
import { createApp } from '../server/app.ts';

// The platform normally preserves the original URL. Also accept its resolved
// function URL with the rewrite capture, preserving media query parameters.
const handler = express();
handler.disable('x-powered-by');
handler.use((req, _res, next) => {
  if (req.path === '/api/gift') {
    const params = new URLSearchParams(req.url.split('?')[1]);
    const path = params.get('path');
    params.delete('path');
    if (path && /^[\w-]+(?:\/[\w-]+)*$/.test(path)) req.url = '/api/' + path + '?' + params;
  }
  next();
});
handler.use(createApp());
export default handler;
