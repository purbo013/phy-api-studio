<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import jsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";
import htmlWorker from "monaco-editor/esm/vs/language/html/html.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";

const monacoGlobal = self as unknown as {
  MonacoEnvironment?: { getWorker: (_moduleId: string, label: string) => Worker };
  __apiStudioMonacoThemesDefined?: boolean;
};

if (!monacoGlobal.MonacoEnvironment) {
  monacoGlobal.MonacoEnvironment = {
    getWorker(_moduleId: string, label: string) {
      if (label === "json") return new jsonWorker();
      if (label === "html" || label === "handlebars" || label === "razor") return new htmlWorker();
      if (label === "typescript" || label === "javascript") return new tsWorker();
      return new editorWorker();
    },
  };
}

if (!monacoGlobal.__apiStudioMonacoThemesDefined) {
  monaco.editor.defineTheme("api-studio-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#17191D",
      "editor.lineHighlightBackground": "#202329",
      "editorLineNumber.foreground": "#5C6574",
      "editorCursor.foreground": "#3692C7",
      "editor.selectionBackground": "#3692C744",
    },
  });

  monaco.editor.defineTheme("api-studio-light", {
    base: "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#FFFFFF",
      "editor.lineHighlightBackground": "#F7F9FC",
      "editorCursor.foreground": "#3692C7",
      "editor.selectionBackground": "#3692C733",
    },
  });
  monacoGlobal.__apiStudioMonacoThemesDefined = true;
}

const props = withDefaults(
  defineProps<{
    modelValue: string;
    language?: string;
    readOnly?: boolean;
    theme?: "dark" | "light";
    wordWrap?: "on" | "off";
  }>(),
  {
    language: "json",
    readOnly: false,
    theme: "dark",
    wordWrap: "on",
  }
);

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
}>();

const containerRef = ref<HTMLElement | null>(null);
let editor: monaco.editor.IStandaloneCodeEditor | null = null;
let resizeObserver: ResizeObserver | null = null;
let updatingFromProp = false;

onMounted(() => {
  if (!containerRef.value) return;

  editor = monaco.editor.create(containerRef.value, {
    value: props.modelValue,
    language: props.language,
    theme: props.theme === "dark" ? "api-studio-dark" : "api-studio-light",
    readOnly: props.readOnly,
    automaticLayout: false,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    fontSize: 12.5,
    fontFamily: '"JetBrains Mono", "Fira Code", Consolas, monospace',
    lineNumbersMinChars: 3,
    tabSize: 2,
    wordWrap: props.wordWrap,
    folding: true,
    renderLineHighlight: "line",
    padding: { top: 8, bottom: 8 },
  });

  editor.onDidChangeModelContent(() => {
    if (updatingFromProp || !editor) return;
    emit("update:modelValue", editor.getValue());
  });

  resizeObserver = new ResizeObserver(() => {
    editor?.layout();
  });
  resizeObserver.observe(containerRef.value);
});

watch(
  () => props.modelValue,
  (next) => {
    if (!editor) return;
    if (editor.getValue() !== next) {
      updatingFromProp = true;
      editor.setValue(next ?? "");
      updatingFromProp = false;
    }
  }
);

watch(
  () => props.language,
  (lang) => {
    const model = editor?.getModel();
    if (model) {
      monaco.editor.setModelLanguage(model, lang || "plaintext");
    }
  }
);

watch(
  () => props.theme,
  (t) => {
    monaco.editor.setTheme(t === "dark" ? "api-studio-dark" : "api-studio-light");
  }
);

watch(
  () => props.readOnly,
  (ro) => {
    editor?.updateOptions({ readOnly: ro });
  }
);

watch(
  () => props.wordWrap,
  (ww) => {
    editor?.updateOptions({ wordWrap: ww });
  }
);

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  editor?.dispose();
  editor = null;
});
</script>

<template>
  <div ref="containerRef" class="monaco-host"></div>
</template>

<style scoped>
.monaco-host {
  width: 100%;
  height: 100%;
  min-height: 120px;
}
</style>
