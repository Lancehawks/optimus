"use dom";

// The web app's BlockNote editor, running in a web view (an Expo DOM
// component), so notes keep exactly the blocks and formatting the web saves.
// The schema matches src/components/notes/editor/schema.js on the web.

import { useEffect, useRef, type Ref } from "react";
import {
  BlockNoteEditor,
  BlockNoteSchema,
  createCodeBlockSpec,
  createHeadingBlockSpec,
  defaultBlockSpecs,
  defaultInlineContentSpecs,
} from "@blocknote/core";
import { en } from "@blocknote/core/locales";
import { createReactInlineContentSpec, useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import { useDOMImperativeHandle, type DOMImperativeFactory } from "expo/dom";
import codeLanguages from "./codeLanguages.json";
import "@blocknote/mantine/style.css";

type MentionKind = "task" | "project" | "note";

// Set by the mounted editor; mention chips call it when tapped.
let openMention: ((kind: MentionKind, id: string) => void) | null = null;

const MENTION_HREFS: Record<MentionKind, (id: string) => string> = {
  task: (id) => `/tasks?task_id=${id}`,
  project: (id) => `/projects?project_id=${id}`,
  note: (id) => `/notes?note_id=${id}`,
};

const Mention = createReactInlineContentSpec(
  {
    type: "mention",
    propSchema: {
      kind: { default: "note", values: ["task", "project", "note"] },
      id: { default: "" },
      label: { default: "" },
    },
    content: "none",
  },
  {
    render: ({ inlineContent }) => {
      const { kind, id, label } = inlineContent.props as { kind: MentionKind; id: string; label: string };
      return (
        <span
          role="link"
          className="note-mention"
          data-mention-kind={kind}
          onClick={(event) => {
            event.preventDefault();
            openMention?.(kind, id);
          }}
        >
          @{label}
        </span>
      );
    },
    toExternalHTML: ({ inlineContent }) => {
      const { kind, id, label } = inlineContent.props as { kind: MentionKind; id: string; label: string };
      return (
        <a href={(MENTION_HREFS[kind] ?? MENTION_HREFS.note)(encodeURIComponent(id))} data-mention-kind={kind} data-mention-id={id}>
          @{label}
        </a>
      );
    },
    parse: (element) => {
      const { mentionKind: kind, mentionId: id } = element.dataset || {};
      if (element.tagName !== "A" || !kind || !(kind in MENTION_HREFS) || !id) return undefined;
      return { kind: kind as MentionKind, id, label: (element.textContent || "").replace(/^@/, "") };
    },
  }
);

// The web highlights code with @blocknote/code-block, whose grammars more than
// double the size of this bundle (3.6 MB without, 8 MB with), so the phone
// shows code plain. It still needs the same language list: BlockNote refuses
// a code block whose language isn't listed. codeLanguages.json is that list,
// copied from the web's package; tests/mobile-app.test.cjs keeps them equal.
const CODE_BLOCK_OPTIONS = codeLanguages;

const noteSchema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    heading: createHeadingBlockSpec({ levels: [1, 2, 3] }),
    codeBlock: createCodeBlockSpec(CODE_BLOCK_OPTIONS),
  },
  inlineContentSpecs: {
    ...defaultInlineContentSpecs,
    mention: Mention,
  },
});

// Notes written before BlockNote use TipTap markup for checklists and
// highlights; rewrite those into shapes BlockNote parses (as the web does).
function toBlockNoteHtml(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll('li[data-type="taskItem"]').forEach((item) => {
    const checkbox = doc.createElement("input");
    checkbox.type = "checkbox";
    if (item.getAttribute("data-checked") === "true") checkbox.setAttribute("checked", "");
    item.querySelector(":scope > label")?.remove();
    const body = item.querySelector(":scope > div");
    if (body) body.replaceWith(...Array.from(body.childNodes));
    item.prepend(checkbox);
  });
  doc.querySelectorAll("mark").forEach((mark) => {
    const span = doc.createElement("span");
    span.setAttribute("data-style-type", "backgroundColor");
    span.setAttribute("data-value", "yellow");
    span.append(...Array.from(mark.childNodes));
    mark.replaceWith(span);
  });
  return doc.body.innerHTML;
}

let converter: BlockNoteEditor<any, any, any> | null = null;
function getConverter() {
  converter ??= BlockNoteEditor.create({ schema: noteSchema });
  return converter;
}

function initialBlocksFor(blocks: unknown[] | null, html: string) {
  if (Array.isArray(blocks) && blocks.length > 0) return blocks as any[];
  if (!html) return undefined;
  const parsed = getConverter().tryParseHTMLToBlocks(toBlockNoteHtml(html));
  return parsed.length > 0 ? parsed : undefined;
}

export type NoteEditorRef = DOMImperativeFactory & {
  // Sends the latest edit to `onChange` now instead of after the pause.
  flush: () => void;
};

export type NoteEditorChange = { content: string; contentBlocks: unknown[] };

const SAVE_DELAY_MS = 600;

export default function NoteEditor({
  initialBlocks,
  initialHtml,
  dark,
  editable,
  onDirty,
  onChange,
  onOpenMention,
  ref,
}: {
  initialBlocks: unknown[] | null;
  initialHtml: string;
  dark: boolean;
  editable: boolean;
  // Called once per batch of unsent edits, so the app knows to wait for them.
  onDirty: () => Promise<void>;
  onChange: (change: NoteEditorChange) => Promise<void>;
  onOpenMention: (kind: MentionKind, id: string) => Promise<void>;
  ref?: Ref<NoteEditorRef>;
  dom?: import("expo/dom").DOMProps;
}) {
  const editor = useCreateBlockNote({
    schema: noteSchema,
    initialContent: initialBlocksFor(initialBlocks, initialHtml),
    dictionary: { ...en, placeholders: { ...en.placeholders, emptyDocument: "Start writing, or type / for blocks" } },
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef(false);

  useEffect(() => {
    openMention = (kind, id) => void onOpenMention(kind, id);
    return () => {
      openMention = null;
    };
  }, [onOpenMention]);

  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!pending.current) return;
    pending.current = false;
    const blocks = editor.document;
    // BlockNote marks empty blocks with U+FFFC; the HTML copy drops it.
    const content = getConverter().blocksToHTMLLossy(blocks).replaceAll("￼", "");
    void onChange({ content, contentBlocks: blocks as unknown[] });
  };

  useDOMImperativeHandle(ref as Ref<NoteEditorRef>, () => ({ flush }), [editor, onChange]);

  useEffect(() => {
    const hide = () => flush();
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      hide();
    };
  });

  return (
    <div className="optimus-note" data-theme={dark ? "dark" : "light"}>
      <style>{CSS}</style>
      <BlockNoteView
        editor={editor}
        editable={editable}
        theme={dark ? "dark" : "light"}
        sideMenu={false}
        onChange={() => {
          if (!editable) return;
          if (!pending.current) void onDirty();
          pending.current = true;
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(flush, SAVE_DELAY_MS);
        }}
      />
    </div>
  );
}

const CSS = `
  html, body { margin: 0; padding: 0; background: transparent; -webkit-tap-highlight-color: transparent; }
  body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .optimus-note { min-height: 100vh; padding-bottom: 40vh; }
  .optimus-note .bn-container, .optimus-note .bn-editor { background: transparent; }
  .optimus-note .bn-editor { padding-inline: 16px; font-size: 16px; line-height: 1.55; }
  .optimus-note[data-theme="light"] { color: #1a1917; }
  .optimus-note[data-theme="dark"] { color: #efeeeb; }
  .optimus-note[data-theme="light"] .bn-root { --bn-colors-editor-background: transparent; --bn-colors-editor-text: #1a1917; }
  .optimus-note[data-theme="dark"] .bn-root { --bn-colors-editor-background: transparent; --bn-colors-editor-text: #efeeeb; }
  .note-mention { color: #3346d3; font-weight: 500; cursor: pointer; }
  .optimus-note[data-theme="dark"] .note-mention { color: #8592f6; }
`;
