import { handle } from '../../lib/app.js';

export const onRequest = ({ request, env, waitUntil }) => handle(request, env, waitUntil);
