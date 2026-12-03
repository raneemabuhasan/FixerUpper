import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { AssistantChat } from './AssistantChat';
import type { ResidentChat } from '../../shared/assistant';

const props = { residentId: 'alex', onNewChat() {}, onConversationChange() {}, async onSaved() {}, onBusyChange() {}, disabled: false };

test('first opening preserves the centered welcome screen and original composer', () => {
  const html = renderToStaticMarkup(createElement(AssistantChat, props));
  expect(html).toContain('assistant-chat is-empty');
  expect(html).toContain('What needs attention?');
  expect(html).toContain('rows="2"');
  expect(html).not.toContain('chat-new-request');
  expect(html).not.toContain('class="chat-panel"');
});

test('a fresh chat started inside the workspace keeps the conversation layout', () => {
  const html = renderToStaticMarkup(createElement(AssistantChat, { ...props, keepConversationLayout: true }));
  expect(html).toContain('assistant-chat has-messages');
  expect(html).toContain('Maintenance assistant');
  expect(html).toContain('chat-new-request');
  expect(html).toContain('rows="1"');
  expect(html).not.toContain('assistant-chat is-empty');
});

test('a restored conversation keeps its messages and active layout', () => {
  const initialChat: ResidentChat = { id: 'saved-chat', title: 'Cabinet sticking', createdAt: '2026-12-03T12:00:00.000Z', updatedAt: '2026-12-03T12:00:00.000Z',
    demo: false, messages: [{ role: 'resident', text: 'My cabinet is sticking', at: '2026-12-03T12:00:00.000Z' }],
    tickets: [{ id: 'saved-ticket', residentId: 'alex', title: 'Cabinet sticking', category: 'General', location: 'Kitchen', description: 'My cabinet is sticking', status: 'submitted', updatedAt: '2026-12-03T12:00:00.000Z', nextAction: 'Maintenance review', events: [] }], proposedDuplicate: null, safetyNotice: null, selfHelp: [], interrupted: false };
  const html = renderToStaticMarkup(createElement(AssistantChat, { ...props, initialChat }));
  expect(html).toContain('assistant-chat has-messages');
  expect(html).toContain('My cabinet is sticking');
  expect(html).not.toContain('Request saved');
  expect(html).not.toContain('chat-request-receipt');
  expect(html).toContain('rows="1"');
});
