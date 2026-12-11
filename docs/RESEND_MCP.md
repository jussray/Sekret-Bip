# Resend MCP for onboarding agents

This repository declares the hosted Resend MCP server for OpenCode through `opencode.json`, disabled by default. Enable only in an explicitly approved isolated synthetic or staging profile; do not change the committed default.

## Authenticate

After the approved isolated profile is configured and the required skills in `config/mcp-skill-routing.json` are loaded, authenticate locally:

```bash
opencode mcp auth resend
opencode mcp list
```

OpenCode stores OAuth credentials outside the repository. Never commit Resend API keys, OAuth tokens, Supabase service-role keys, invite codes, or private teen/parent content.

## Intended use

Agents may use Resend MCP to support the parent/trusted-adult onboarding email path by:

- inspecting sender-domain verification and redacted metadata only (status, aggregate counts, fixed error codes);
- drafting or reviewing minimal invite templates;
- checking delivery status and failures;
- validating that email failure preserves the manual invite-code path.

Never request raw provider logs, message bodies, recipient addresses, invite codes, credentials, or unredacted request/response payloads. If the provider cannot guarantee redaction before returning data to the agent, do not invoke that tool. Use synthetic fixtures or a separately reviewed, redacting server-side diagnostic instead.

## Production boundary

MCP access does not configure the application runtime. Production delivery still requires the approved Supabase Edge Function release lane and these Supabase secrets:

```txt
RESEND_API_KEY=<stored only in Supabase secrets>
PARENT_INVITE_FROM_EMAIL=Se'kret Bip <invite@sekretbip.net>
```

The canonical Resend sender domain is `sekretbip.net`. Provider verification must be green before production email delivery can be considered available.

This connector is not authorized to send live onboarding email, mutate contacts, publish templates, change domains, rotate keys, deploy functions, or access or alter production data. Use separately approved native release and operational paths with recorded Control Room evidence.

Invite content must remain minimal and must not expose private teen content.
