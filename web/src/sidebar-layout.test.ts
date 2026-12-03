import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { expect, test } from 'vitest';
import { ResidentSidebar } from './ResidentSidebar';
import { ChatWorkspace } from './ChatWorkspace';

const noop = () => {};
const props = { resident: { id: 'alex', name: 'Alex', unit: '108' }, onSignOut: noop, open: true, mobileOpen: false, onCollapse: noop, onMobileClose: noop,
  theme: 'light' as const, onThemeChange: noop, revision: 0, disabled: false };
function renderSidebar(open: boolean) {
  return renderToStaticMarkup(createElement(MemoryRouter, {}, createElement(ResidentSidebar, { ...props, open })));
}

test('main navigation owns Resolve branding, current navigation links, and recent chats', () => {
  const html = renderSidebar(true);
  expect(html).toContain('Resolve resident dashboard');
  expect(html).toContain('Dashboard');
  expect(html).toContain('My requests');
  expect(html).toContain('Recent chats');
  expect(html).toContain('Collapse navigation');
  expect(html).toContain("Alex&#x27;s account menu, Unit 108");
  expect(html).not.toContain('<h2>Resident workspace</h2>');
  expect(html).toContain('Appearance');
  expect(html).toContain('Light mode');
  expect(html).not.toContain('<select');
  expect(html).not.toContain('UIAble');
});

test('desktop navigation can hide completely, while a mobile dialog remains available', () => {
  const html = renderSidebar(false);
  expect(html).toContain('class="resident-sidebar" hidden=""');
  expect(html).toContain('<dialog id="resident-mobile-navigation"');
  expect(html).toContain('Close navigation');
});

test('initial chat keeps its original welcome layout without a separate history sidebar', () => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/app/new'] },
    createElement(ChatWorkspace, { residentId: 'alex', async onSaved() {}, onBusyChange: noop, disabled: false })));
  expect(html).toContain('assistant-chat is-empty');
  expect(html).toContain('What needs attention?');
  expect(html).not.toContain('Recent chats');
  expect(html).not.toContain('<dialog');
});

test('opening saved chat history opts into the fixed viewport layout', () => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/app/new?chat=saved-chat'] },
    createElement(ChatWorkspace, { residentId: 'alex', async onSaved() {}, onBusyChange: noop, disabled: false })));
  expect(html).toContain('chat-workspace chat-history-fixed');
  expect(html).toContain('Opening conversation…');
});

test('a new request does not use the fixed history layout', () => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/app/new'] },
    createElement(ChatWorkspace, { residentId: 'alex', async onSaved() {}, onBusyChange: noop, disabled: false })));
  expect(html).not.toContain('chat-history-fixed');
  expect(html).toContain('assistant-chat is-empty');
});
