import { handle } from '../../lib/app.js';

export const onRequest = ({ request, env }) => handle(request, env);
