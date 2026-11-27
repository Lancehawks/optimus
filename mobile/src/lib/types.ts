// Shapes the Optimus API returns (snake_case, as on the web).

export type TaskStatus = "todo" | "in_progress" | "on_hold" | "done";
export type TaskPriority = "low" | "medium" | "high" | "urgent";

export type Tag = { id: string; name: string; color: string | null };

export type TaskBlock = {
  id: string;
  title?: string;
  start_time: string;
  end_time: string;
  all_day?: boolean;
  repeats?: boolean;
};

export type Task = {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  project_id: string | null;
  project_name?: string | null;
  project_color?: string | null;
  parent_task_id?: string | null;
  estimated_minutes?: number | null;
  recurrence_rule?: "daily" | "weekly" | "monthly" | null;
  completed_at?: string | null;
  is_project_owner?: boolean;
  tags?: Tag[];
  subtask_count?: number;
  subtask_done_count?: number;
  blocking_count?: number;
  next_block?: TaskBlock | null;
  created_at: string;
};

export type TaskDetail = Task & {
  subtasks: Task[];
  dependencies: { id: string; title: string; status: TaskStatus }[];
  blocks: TaskBlock[];
};

export type Pagination = { limit: number; hasMore: boolean; nextCursor: string | null; totalCount?: number; filteredCount?: number };

export type EventStatus = "scheduled" | "in_progress" | "done" | "missed" | "cancelled";

export type CalendarEvent = {
  id: string;
  user_id: string;
  is_project_owner?: boolean;
  calendar_id: string | null;
  title: string;
  description: string | null;
  location: string | null;
  start_time: string;
  end_time: string;
  all_day: boolean;
  start_date?: string | null;
  end_date?: string | null;
  event_timezone?: string | null;
  recurrence_rule: string | null;
  project_id: string | null;
  project_name?: string | null;
  project_color?: string | null;
  event_color: string | null;
  status: EventStatus | null;
  event_type: "event" | "focus" | "time_block" | null;
  calendar_name?: string | null;
  calendar_color?: string | null;
  google_event_id?: string | null;
  linked_tasks: { id: string; title: string; status: TaskStatus; project_name?: string | null }[];
  occurrence_status?: EventStatus;
  _isRecurrenceInstance?: boolean;
  _masterEventId?: string;
  _occurrenceDate?: string;
};

export type Project = {
  id: string;
  name: string;
  color: string | null;
  status?: string;
  member_count?: number;
  is_archived?: boolean;
};

export type DayPlanBlock = { id: string; title: string; start_time: string; end_time: string | null };

// A block in the member's day plan template; times are "HH:MM:SS".
export type DayPlanTemplateBlock = DayPlanBlock & { color?: string | null; position?: number };

export type Overview = {
  metrics: {
    openTasks?: number;
    dueToday?: number;
    attentionCount?: number;
    tasksCompletedThisWeek?: number;
    activeProjects?: number;
  };
  attentionTasks: (Pick<Task, "id" | "title" | "status" | "priority" | "due_date" | "project_name" | "blocking_count">)[];
  upcomingTasks: (Pick<Task, "id" | "title" | "priority" | "due_date" | "project_name">)[];
  events: Pick<CalendarEvent, "id" | "title" | "start_time" | "end_time" | "all_day" | "start_date" | "end_date" | "project_name">[];
  dayPlanBlocks: DayPlanBlock[];
};

export type RoutineSection = {
  id: string;
  name: string;
  color: string | null;
  items: { id: string; name: string; position: number }[];
};

export type Notebook = { id: string; name: string; color?: string | null; icon?: string | null; note_count?: number };

export type Note = {
  id: string;
  user_id: string;
  title: string;
  content: string;
  content_blocks: unknown[] | null;
  notebook_id: string | null;
  notebook_name?: string | null;
  project_id: string | null;
  project_name?: string | null;
  is_pinned: boolean;
  is_journal?: boolean;
  is_project_owner?: boolean;
  updated_by_name?: string | null;
  revision: number;
  updated_at: string;
  created_at: string;
};

export type AppNotification = {
  id: string;
  type: string;
  title: string | null;
  body: string | null;
  entity_type: string | null;
  entity_id: string | null;
  metadata: { href?: string; status?: string; invitation_id?: string; [key: string]: unknown };
  read_at: string | null;
  created_at: string;
  project: { id: string; name: string; color: string | null } | null;
  invitation: { id: string; status: string } | null;
  actor: { id: string; full_name: string | null } | null;
};
