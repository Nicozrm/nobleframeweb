/* ============================================================================
   Application registry

   Every app is described here and implemented in its own module. A definition
   is deliberately small:

     id            stable key; also selects the icon artwork
     name          what the menu bar and dock call it
     size/min      opening geometry
     toolbar       true for a taller unified title bar
     singleton     reuse the existing window instead of opening a second
     launch(win)   build the UI; may return a cleanup function
     menus(win)    the app's own menu-bar menus
   ========================================================================== */

import { bus } from '../core/bus.js';
import { prefs } from '../core/store.js';
import { wm } from '../shell/windows.js';

import * as Files from './files.js';
import * as Terminal from './terminal.js';
import * as Notes from './notes.js';
import * as Web from './web.js';
import * as Studio from './studio.js';
import * as Forge from './forge.js';
import * as Settings from './settings.js';
import * as Calc from './calc.js';
import * as Activity from './activity.js';
import * as About from './about.js';
import * as Photos from './photos.js';
import * as Calendar from './calendar.js';

/* Shared Edit menu — apps that host text fields all want exactly this. */
export const editMenu = () => ({
  label: 'Edit',
  items: [
    { label: 'Undo', key: '⌘Z', action: () => document.execCommand('undo') },
    { label: 'Redo', key: '⇧⌘Z', action: () => document.execCommand('redo') },
    '-',
    { label: 'Cut', key: '⌘X', action: () => document.execCommand('cut') },
    { label: 'Copy', key: '⌘C', action: () => document.execCommand('copy') },
    { label: 'Paste', key: '⌘V', action: () => document.execCommand('paste') },
    { label: 'Select All', key: '⌘A', action: () => document.execCommand('selectAll') },
  ],
});

export const registry = {
  files: {
    id: 'files', name: 'Files', size: [860, 540], min: [520, 340], toolbar: true,
    launch: Files.launch, menus: Files.menus,
  },
  terminal: {
    id: 'terminal', name: 'Terminal', size: [700, 440], min: [380, 220], plainBody: true,
    launch: Terminal.launch, menus: Terminal.menus,
  },
  notes: {
    id: 'notes', name: 'Notes', size: [760, 520], min: [420, 300], toolbar: true,
    launch: Notes.launch, menus: Notes.menus,
  },
  web: {
    id: 'web', name: 'Web', size: [980, 640], min: [520, 380], toolbar: true,
    launch: Web.launch, menus: Web.menus,
  },
  studio: {
    id: 'studio', name: 'Studio', size: [900, 620], min: [640, 480],
    launch: Studio.launch, menus: Studio.menus,
  },
  forge: {
    id: 'forge', name: 'Forge', size: [980, 620], min: [620, 400],
    launch: Forge.launch, menus: Forge.menus,
  },
  settings: {
    id: 'settings', name: 'Settings', size: [820, 580], min: [640, 440], singleton: true, toolbar: true,
    launch: Settings.launch, menus: Settings.menus,
  },
  calc: {
    id: 'calc', name: 'Calculator', size: [268, 400], min: [240, 340],
    launch: Calc.launch, menus: Calc.menus,
  },
  activity: {
    id: 'activity', name: 'Activity', size: [640, 520], min: [420, 360], singleton: true,
    launch: Activity.launch, menus: Activity.menus,
  },
  photos: {
    id: 'photos', name: 'Photos', size: [900, 600], min: [520, 380], toolbar: true,
    launch: Photos.launch, menus: Photos.menus,
  },
  calendar: {
    id: 'calendar', name: 'Calendar', size: [820, 560], min: [520, 380], toolbar: true,
    launch: Calendar.launch, menus: Calendar.menus,
  },
  about: {
    id: 'about', name: 'About', size: [460, 560], min: [400, 440], singleton: true,
    launch: About.launch, menus: About.menus,
  },
};

/** Order of tiles in a fresh dock. */
export const DEFAULT_DOCK = [
  'files', 'web', 'notes', 'terminal', 'studio', 'forge',
  'photos', 'calendar', 'calc', 'activity', 'settings',
];

/** Apps shown in the grid and search, in a sensible reading order. */
export const APP_ORDER = [
  'files', 'web', 'notes', 'terminal', 'studio', 'forge',
  'photos', 'calendar', 'calc', 'activity', 'settings', 'about',
];

/* ---------------------------------------------------------------------------
   The desktop's own menus, used when no app has focus.
   -------------------------------------------------------------------------*/
export const desktopMenus = () => [
  {
    label: 'File',
    items: [
      { label: 'New Folder', key: '⇧⌘N', action: () => bus.emit('desktop:new-folder') },
      { label: 'New Note', action: () => bus.emit('open:app', { id: 'notes', fresh: true }) },
      '-',
      { label: 'Open Files', key: '⌘O', action: () => bus.emit('open:app', { id: 'files' }) },
    ],
  },
  {
    label: 'View',
    items: [
      { label: 'Show Desktop Icons', checked: () => prefs.get('showDesktopIcons'), action: () => prefs.toggle('showDesktopIcons') },
      { label: 'Clean Up Icons', action: () => bus.emit('desktop:cleanup') },
      '-',
      { label: 'Change Wallpaper…', action: () => bus.emit('open:app', { id: 'settings', arg: 'appearance' }) },
    ],
  },
  {
    label: 'Go',
    items: [
      { label: 'Overview', key: '⌃↑', action: () => bus.emit('open:overview') },
      { label: 'App Grid', key: 'F4', action: () => bus.emit('open:grid') },
      '-',
      ...Array.from({ length: wm.spaceCount?.() || 1 }, (_, i) => ({
        label: 'Space ' + (i + 1),
        key: '⌃' + (i + 1),
        checked: wm.currentSpace?.() === i,
        action: () => wm.gotoSpace(i),
      })),
    ],
  },
];

/* ---------------------------------------------------------------------------
   The Ω menu.
   -------------------------------------------------------------------------*/
export const systemMenu = () => [
  { label: 'About This System', action: () => bus.emit('open:app', { id: 'about' }) },
  '-',
  { label: 'System Settings…', key: '⌘,', action: () => bus.emit('open:app', { id: 'settings' }) },
  { label: 'App Grid', key: 'F4', action: () => bus.emit('open:grid') },
  '-',
  {
    label: 'Recent Items',
    submenu: () => {
      const recent = bus.recent || [];
      return recent.length
        ? recent.slice(0, 8).map((r) => ({ label: r.label, action: r.action }))
        : [{ label: 'None', disabled: true }];
    },
  },
  '-',
  { label: 'Force Quit…', key: '⌥⌘⎋', action: () => bus.emit('open:forcequit') },
  '-',
  { label: 'Sleep', action: () => bus.emit('session:sleep') },
  { label: 'Restart…', action: () => bus.emit('session:restart') },
  { label: 'Shut Down…', action: () => bus.emit('session:shutdown') },
  '-',
  { label: 'Lock Screen', key: '⌃⌘Q', action: () => bus.emit('session:lock') },
];

export const appList = () => APP_ORDER.map((id) => registry[id]).filter(Boolean);
