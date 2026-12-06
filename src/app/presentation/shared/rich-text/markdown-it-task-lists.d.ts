declare module 'markdown-it-task-lists' {
  import type { MarkdownIt } from 'markdown-it';

  interface TaskListsOptions {
    enabled?: boolean;
    label?: boolean;
  }

  export default function taskLists(
    markdownIt: MarkdownIt,
    options?: TaskListsOptions,
  ): void;
}
