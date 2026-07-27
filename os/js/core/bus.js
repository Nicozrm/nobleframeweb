/* ============================================================================
   System event bus

   The shell modules (window manager, dock, menu bar, overlays) never import
   each other directly — they talk through here. That keeps the dependency
   graph acyclic and lets any piece be loaded, replaced or removed on its own.

   Events
   ------
   win:open      { win }            a window appeared
   win:close     { win }            a window went away
   win:focus     { win }            focus moved (win may be null)
   win:minimize  { win }
   win:restore   { win }
   win:update    { win }            title / state changed; chrome should re-read
   app:launch    { id }             an app was asked to start
   app:quit      { id }             every window of an app closed
   space:change  { index }
   notify        { title, body, app, icon, actions }
   session       { phase }          boot | lock | desktop | sleep | restart
   ========================================================================== */

import { emitter } from './dom.js';

export const bus = emitter();
