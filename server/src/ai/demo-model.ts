// Temporary, deterministic demo provider. Real coordinator tools still validate and save tickets.
import type { ModelClient, ModelRequest, ModelResponse } from './model.ts';

export class DemoModel implements ModelClient {
  readonly name = 'scripted-demo';
  async complete(request: ModelRequest): Promise<ModelResponse> {
    const tool = (name: string, input: unknown): ModelResponse => ({ content: [{ type: 'tool_use', id: `demo-${request.messages.length}`, name, input }], stopReason: 'tool_use' });
    const reply = (message: string, intent = 'info') => tool('reply_to_resident', { message, intent });
    const last = request.messages.at(-1);
    const results = last?.role === 'user' ? last.content.filter(b => b.type === 'tool_result') : [];
    if (results.length) {
      const failed = results.some(b => b.type === 'tool_result' && b.is_error);
      return reply(failed ? 'Demo: the request could not be saved. Please start a new chat and try again.' : 'Your request has been submitted for maintenance review. Use the request link below to track it.', failed ? 'info' : 'ticket_created');
    }
    const texts = request.messages.filter(m => m.role === 'user').flatMap(m => m.content.filter((b): b is Extract<typeof b, { type: 'text' }> => b.type === 'text').map(b => b.text.replace(/^\[App context, not written by the resident\][\s\S]*?\n\n/, ''))).filter(Boolean);
    if (texts.length === 1) return reply('Demo: where in your home is this happening? Please enter a location, such as Kitchen sink.', 'clarify');
    const latestText = last?.role === 'user' ? last.content.filter(b => b.type === 'text').map(b => b.type === 'text' ? b.text : '').join('') : '';
    if (/Filed in this chat: (?!none)[^\n]+/.test(latestText)) return reply('This chat already submitted a request. Use its link to track it, or choose New chat to report another issue.');
    const description = texts[0] ?? '';
    const location = texts.at(-1) ?? '';
    if (location.length > 200) return reply('Please enter a location under 200 characters.', 'clarify');
    // One ticket per chat; the coordinator independently prevents repeat filing.
    return tool('create_ticket', { title: description.slice(0, 120), description, location, category: 'Maintenance' });
  }
}
