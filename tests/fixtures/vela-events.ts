import { eventBus } from '../../server/events.ts';

// Keep stdout exclusively for JSON-RPC in the child process.
eventBus.subscribe(event => {
  if (event.type === 'account:updated') process.stderr.write('account:updated\n');
});
