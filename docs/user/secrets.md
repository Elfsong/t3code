# Secrets

When an agent needs a token or password, enter it in the private request card to keep it out of chat. You can also select a configured 1Password reference.

## Use a secret once or remember it

- **Use once** answers this request. Clicking it or pressing Enter uses the secret without remembering it for future requests.
- On web and desktop, hold **Use once** for about a second until the ring fills and the button changes to **Save and use**, then release to save a token for this session. Move outside the button or press Escape to cancel. You can also choose **Save and use** from the button's options menu. On the native mobile apps, turn on **Remember for this session** and choose **Save and use**.
- T4 saves a remembered token on the server running that session. A 1Password entry saves only the reference. A typed value stays in the server's private secrets directory until you replace or remove it.
- **Decline** closes the request without providing a secret.

For shell commands, the agent can read each delivered file for about 24 hours. A remembered entry can supply a fresh file after the old one expires. For tools, T4 supplies a one-time reference.

## Manage session secrets

On web or desktop, select the environment in **Settings → Secrets → Session secrets** to replace or remove an entry. Removing one stops future automatic answers. Files or copies already delivered may still be available. To invalidate the token itself, revoke it at the service that issued it.

T4 automatically answers only when the project, conversation, provider instance, provider thread, exact request name and delivery method match. A card with a setup link also needs the same HTTPS page. For example, save an Overleaf Git token from the card that links to your Overleaf settings. A request without that link will ask separately. For requests without a link, you can also use **Add secret** in Settings.

Restarting T4 or renaming the conversation keeps the entry. Switching providers, starting a new provider thread or forking the conversation requires a separate entry. If the name changes, the vault is locked or several entries match, T4 asks again. Cards with multiple fields, temporary sign-in links, older servers and accounts without permission to manage providers do not offer session saving.

## Connect 1Password

Install and sign in to the [1Password CLI](https://developer.1password.com/docs/cli/) (`op`) on the **T4 server machine**. On headless or remote servers, use a [1Password service account](./secrets-1password-service-account.md) or [1Password Connect](./secrets-1password-connect.md) so `op` doesn't wait for desktop approval.

1. Open **Settings → Secrets → Add provider** (configured per environment).
2. Enter a name and the 1Password account shorthand, sign-in address (without `https://`), or ID from `op account list`.

## Use secret references

Credential fields in Settings (provider env vars, source control tokens, usage keys, device host tokens) include a source picker: choose **Value** for a literal value or select your 1Password provider and paste a reference like `op://vault/item/field`.

- Click the check button to verify a reference immediately.
- T4 reads secrets on demand (e.g. when starting a provider). If 1Password is locked, unlock it on the server and click **Refresh** in **Settings → Providers**.
- Removing a secret provider clears fields referencing it in T4 without touching 1Password.

## When you paste API keys

On web and desktop, paste one key per line, on its own or as `NAME=value`. Recognized keys appear as chips. Other lines stay in the draft, so check them before sending. Detection covers common key formats, including OpenRouter, Anthropic, OpenAI and GitHub. It can miss unfamiliar formats and keys embedded in prose. Public variables such as `VITE_*` are skipped. Older servers paste everything as text.

- Select a chip to check the value, rename it or remove it. If two keys have the same name, rename one or choose **Replace existing** on the duplicate.
- Choose **Secure key** or **Secure all** to save each key in a private file on the server. The agent can read the files for about 24 hours. Review your message before sending. It includes the names and file references. To switch machines, remove those references from the draft and secure the keys again on the new machine.
- **Paste as is** puts the full key in your draft after confirmation. **Ctrl+Shift+V** (**Cmd+Shift+V** on macOS) skips detection entirely.
- If the agent is asking for a secret, pasting a single key fills an empty hidden field on that request. You still choose whether to save it.
- If a question requires a minimum number of selections, pasted keys stay in your thread draft. Review them after you answer the question.
