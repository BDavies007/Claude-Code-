// ════════════════════════════════════════════════════════════════════
// Typed database models for Executive OS.
//
// These mirror the SQL schema in `supabase/migrations/0001_init.sql`.
// The `Database` type is compatible with `@supabase/supabase-js` generics
// so `createClient<Database>()` gives you fully-typed queries.
// ════════════════════════════════════════════════════════════════════

export type TaskStatus = "todo" | "in_progress" | "blocked" | "done";
export type TaskPriority = "low" | "medium" | "high" | "critical";
export type DecisionStatus = "proposed" | "approved" | "rejected" | "deferred";
export type MeetingStatus = "scheduled" | "completed" | "cancelled";
export type OpportunityStage =
  | "prospect"
  | "qualified"
  | "proposal"
  | "negotiation"
  | "won"
  | "lost";
export type RiskLevel = "low" | "medium" | "high" | "critical";

export type Profile = {
  id: string;
  full_name: string | null;
  title: string | null;
  company_name: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export type Company = {
  id: string;
  user_id: string;
  name: string;
  industry: string | null;
  website: string | null;
  location: string | null;
  size: string | null;
  description: string | null;
  logo_url: string | null;
  created_at: string;
  updated_at: string;
}

export type Contact = {
  id: string;
  user_id: string;
  company_id: string | null;
  full_name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type Meeting = {
  id: string;
  user_id: string;
  company_id: string | null;
  title: string;
  status: MeetingStatus;
  location: string | null;
  starts_at: string;
  ends_at: string | null;
  attendees: string[];
  agenda: string | null;
  notes: string | null;
  summary: string | null;
  created_at: string;
  updated_at: string;
}

export type Task = {
  id: string;
  user_id: string;
  company_id: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  assignee: string | null;
  created_at: string;
  updated_at: string;
}

export type Decision = {
  id: string;
  user_id: string;
  company_id: string | null;
  title: string;
  context: string | null;
  options: string | null;
  decision: string | null;
  rationale: string | null;
  status: DecisionStatus;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
}

export type Opportunity = {
  id: string;
  user_id: string;
  company_id: string | null;
  name: string;
  stage: OpportunityStage;
  value: number | null;
  currency: string;
  probability: number | null;
  close_date: string | null;
  owner: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type Risk = {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  level: RiskLevel;
  mitigation: string | null;
  is_open: boolean;
  created_at: string;
  updated_at: string;
}

export type DailyBrief = {
  id: string;
  user_id: string;
  brief_date: string;
  headline: string | null;
  summary: string | null;
  highlights: string[];
  created_at: string;
  updated_at: string;
}

export type AiAgent = {
  id: string;
  user_id: string;
  name: string;
  role: string;
  description: string | null;
  status: string;
  accent: string | null;
  last_active: string | null;
  created_at: string;
  updated_at: string;
}

// ── Integrations (Phase 0) ──────────────────────────────────────────
export type IntegrationProvider = "google";
export type SyncConnector = "gcal" | "gmail" | "gdrive";

export type IntegrationAccount = {
  id: string;
  user_id: string;
  provider: IntegrationProvider;
  email: string | null;
  scopes: string[];
  access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
  status: "connected" | "error" | "revoked";
  connected_at: string;
  updated_at: string;
}

export type SyncState = {
  id: string;
  user_id: string;
  connector: SyncConnector;
  cursor: string | null;
  config: { folderId?: string; folderName?: string };
  last_synced_at: string | null;
  status: "idle" | "running" | "error";
  last_error: string | null;
  updated_at: string;
}

export type SyncRun = {
  id: string;
  user_id: string;
  connector: SyncConnector;
  started_at: string;
  finished_at: string | null;
  status: "running" | "success" | "error";
  items_upserted: number;
  error: string | null;
}

export type ExternalLink = {
  id: string;
  user_id: string;
  provider: IntegrationProvider;
  source: SyncConnector;
  external_id: string;
  entity_table: string;
  entity_id: string;
  raw: unknown;
  synced_at: string;
}

export type Document = {
  id: string;
  user_id: string;
  title: string;
  source: string | null;
  mime_type: string | null;
  drive_file_id: string | null;
  web_url: string | null;
  content: string | null;
  source_modified_at: string | null;
  embedding_model: string | null;
  index_note: string | null;
  created_at: string;
  updated_at: string;
}

/** One search hit: a document and its best-matching passage. */
export type DocumentMatch = {
  document_id: string;
  title: string;
  web_url: string | null;
  source: string | null;
  mime_type: string | null;
  source_modified_at: string | null;
  snippet: string;
  score: number;
}

export type DocumentChunk = {
  id: string;
  user_id: string;
  document_id: string;
  chunk_index: number;
  content: string;
  created_at: string;
}

export type Suggestion = {
  id: string;
  user_id: string;
  source: string;
  kind: "task" | "contact";
  title: string;
  detail: string | null;
  payload: Record<string, unknown>;
  status: "pending" | "accepted" | "dismissed";
  created_at: string;
  updated_at: string;
}

// ── Convenience joins ───────────────────────────────────────────────
export type ContactWithCompany = Contact & { company: Company | null };
export type MeetingWithCompany = Meeting & { company: Company | null };
export type OpportunityWithCompany = Opportunity & { company: Company | null };

// ── Supabase generic helper types ──────────────────────────────────
type Row<T> = T;
type Insert<T> = Partial<T>;
type Update<T> = Partial<T>;

type TableShape<T> = {
  Row: Row<T>;
  Insert: Insert<T>;
  Update: Update<T>;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      profiles: TableShape<Profile>;
      companies: TableShape<Company>;
      contacts: TableShape<Contact>;
      meetings: TableShape<Meeting>;
      tasks: TableShape<Task>;
      decisions: TableShape<Decision>;
      opportunities: TableShape<Opportunity>;
      risks: TableShape<Risk>;
      daily_briefs: TableShape<DailyBrief>;
      ai_agents: TableShape<AiAgent>;
      integration_accounts: TableShape<IntegrationAccount>;
      sync_state: TableShape<SyncState>;
      sync_runs: TableShape<SyncRun>;
      external_links: TableShape<ExternalLink>;
      documents: TableShape<Document>;
      document_chunks: TableShape<DocumentChunk>;
      suggestions: TableShape<Suggestion>;
    };
    Views: { [_ in never]: never };
    Functions: {
      save_drive_document: {
        Args: {
          p_user_id: string;
          p_file: Record<string, string | null>;
          p_chunks: { content: string; embedding: string | null }[];
          p_model: string | null;
        };
        Returns: string;
      };
      remove_drive_documents: {
        Args: { p_user_id: string; p_file_ids: string[] };
        Returns: number;
      };
      search_documents_by_meaning: {
        Args: {
          query_embedding: string;
          query_model: string;
          match_count?: number;
        };
        Returns: DocumentMatch[];
      };
      search_documents_by_words: {
        Args: { query_text: string; match_count?: number };
        Returns: DocumentMatch[];
      };
    };
    Enums: {
      task_status: TaskStatus;
      task_priority: TaskPriority;
      decision_status: DecisionStatus;
      meeting_status: MeetingStatus;
      opportunity_stage: OpportunityStage;
      risk_level: RiskLevel;
    };
    CompositeTypes: { [_ in never]: never };
  };
}
