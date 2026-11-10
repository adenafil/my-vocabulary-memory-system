import { Sparkle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SwitchRow } from "@/components/ui/switch-row";
import { usePreferences, useUpdatePreferences } from "./use-preferences";

const AI_PROMPT_MCP_NAME_MAX = 80;

/**
 * The copied AI prompt names the dictionary MCP server when one is configured.
 * The name is a hint, not a dependency: the prompt always names the
 * lookup_word and search_terms tools, so a renamed server still works.
 */
export function AiPromptSettings() {
  const preferences = usePreferences();
  const update = useUpdatePreferences();
  const currentName = preferences.data?.aiPromptMcpName ?? null;
  const useByDefault = preferences.data?.aiPromptUseMcp ?? true;
  const [draft, setDraft] = useState(currentName ?? "");

  useEffect(() => setDraft(currentName ?? ""), [currentName]);

  const trimmed = draft.trim();
  const changed = trimmed !== (currentName ?? "");
  const valid = trimmed.length <= AI_PROMPT_MCP_NAME_MAX;

  return <section aria-labelledby="ai-prompt-title" className="rounded-2xl border-2 border-ink bg-card p-5 shadow-hard">
    <p className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground"><Sparkle weight="bold" aria-hidden className="size-3.5" />AI prompt</p>
    <h2 id="ai-prompt-title" className="mt-1 text-xl font-black">Point the prompt at your dictionary.</h2>
    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">The copied prompt can ask your AI app to check a dictionary MCP before using its own knowledge.</p>

    <form
      className="mt-4 flex flex-wrap items-end gap-3 border-t-2 border-border pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && changed) update.mutate({ aiPromptMcpName: trimmed || null });
      }}
    >
      <div className="min-w-0 flex-1 sm:min-w-64">
        <Label htmlFor="ai-prompt-mcp-name">Dictionary MCP name</Label>
        <Input
          id="ai-prompt-mcp-name"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={AI_PROMPT_MCP_NAME_MAX}
          placeholder="e.g. lexicon"
          className="mt-1"
          aria-describedby="ai-prompt-mcp-name-help"
        />
      </div>
      <Button type="submit" disabled={!valid || !changed || update.isPending}>{update.isPending ? "Saving…" : "Save name"}</Button>
    </form>

    <p id="ai-prompt-mcp-name-help" className="mt-2 text-xs leading-snug text-muted-foreground">
      Optional. Use the server name shown in your AI app. The prompt still works without it because it names the lookup_word and search_terms tools.
    </p>

    <div className="mt-3 rounded-xl border-2 border-ink/20 bg-muted/20 p-3">
      <SwitchRow
        label="Use MCP by default"
        help="The Copy AI prompt dialog starts with this choice. You can still turn it off for a single copy."
        checked={useByDefault}
        onChange={(next) => update.mutate({ aiPromptUseMcp: next })}
        disabled={update.isPending}
      />
    </div>
    <p className="mt-2 text-xs leading-snug text-muted-foreground">The MCP server must be connected in your AI app before the prompt can use it.</p>
  </section>;
}
