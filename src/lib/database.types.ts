export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      admin_app_releases: {
        Row: {
          apk_url: string
          force_update: boolean
          id: number
          min_code: number
          published_at: string
          published_by: string | null
          update_notes: string
          version_code: number
          version_name: string
        }
        ComputedFields: never
        Insert: {
          apk_url: string
          force_update?: boolean
          id?: never
          min_code?: number
          published_at?: string
          published_by?: string | null
          update_notes?: string
          version_code: number
          version_name: string
        }
        Update: {
          apk_url?: string
          force_update?: boolean
          id?: never
          min_code?: number
          published_at?: string
          published_by?: string | null
          update_notes?: string
          version_code?: number
          version_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_app_releases_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_audit_logs: {
        Row: {
          action: string
          actor: string | null
          created_at: string
          detail: Json | null
          id: number
          target: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          created_at?: string
          detail?: Json | null
          id?: number
          target?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          created_at?: string
          detail?: Json | null
          id?: number
          target?: string | null
        }
        Relationships: []
      }
      admin_broadcasts: {
        Row: {
          action_label: string
          action_url: string | null
          audience: string
          body: string
          button_label: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: number
          image_url: string | null
          kind: string
          max_impressions: number
          options: NonNullable<Json>
          poke_at: string | null
          poke_count: number
          poke_target_ids: NonNullable<Json>
          release_id: number | null
          repeat_interval_hours: number
          revoked: boolean
          starts_at: string | null
          target_ids: NonNullable<Json>
          title: string
          visual_style: string
        }
        ComputedFields: never
        Insert: {
          action_label?: string
          action_url?: string | null
          audience?: string
          body?: string
          button_label?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: never
          image_url?: string | null
          kind: string
          max_impressions?: number
          options?: NonNullable<Json>
          poke_at?: string | null
          poke_count?: number
          poke_target_ids?: NonNullable<Json>
          release_id?: number | null
          repeat_interval_hours?: number
          revoked?: boolean
          starts_at?: string | null
          target_ids?: NonNullable<Json>
          title?: string
          visual_style?: string
        }
        Update: {
          action_label?: string
          action_url?: string | null
          audience?: string
          body?: string
          button_label?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: never
          image_url?: string | null
          kind?: string
          max_impressions?: number
          options?: NonNullable<Json>
          poke_at?: string | null
          poke_count?: number
          poke_target_ids?: NonNullable<Json>
          release_id?: number | null
          repeat_interval_hours?: number
          revoked?: boolean
          starts_at?: string | null
          target_ids?: NonNullable<Json>
          title?: string
          visual_style?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_broadcasts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_broadcasts_release_id_fkey"
            columns: ["release_id"]
            isOneToOne: false
            referencedRelation: "app_releases"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_email_campaign_recipients: {
        Row: {
          campaign_id: number
          created_at: string
          error_code: string | null
          id: number
          profile_id: string | null
          provider_message_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: number
          created_at?: string
          error_code?: string | null
          id?: number
          profile_id?: string | null
          provider_message_id?: string | null
          status: string
          updated_at?: string
        }
        Update: {
          campaign_id?: number
          created_at?: string
          error_code?: string | null
          id?: number
          profile_id?: string | null
          provider_message_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_email_campaign_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "admin_email_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_email_campaign_recipients_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_email_campaigns: {
        Row: {
          actor_id: string | null
          completed_at: string | null
          created_at: string
          failed_count: number
          id: number
          selected_count: number
          sent_count: number
          status: string
          subject: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          completed_at?: string | null
          created_at?: string
          failed_count?: number
          id?: number
          selected_count: number
          sent_count?: number
          status?: string
          subject: string
        }
        Update: {
          actor_id?: string | null
          completed_at?: string | null
          created_at?: string
          failed_count?: number
          id?: number
          selected_count?: number
          sent_count?: number
          status?: string
          subject?: string
        }
        Relationships: []
      }
      admin_member_group_members: {
        Row: {
          added_at: string
          group_id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          group_id: number
          user_id: string
        }
        Update: {
          added_at?: string
          group_id?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_member_group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "admin_member_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_member_group_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_member_groups: {
        Row: {
          created_at: string
          created_by: string | null
          description: string
          id: number
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string
          id?: number
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string
          id?: number
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_member_groups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_nudges: {
        Row: {
          id: number
          kind: string
          profile_id: string
          sent_at: string
          sent_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: never
          kind: string
          profile_id: string
          sent_at?: string
          sent_by?: string | null
        }
        Update: {
          id?: never
          kind?: string
          profile_id?: string
          sent_at?: string
          sent_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admin_nudges_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      album_photos: {
        Row: {
          album_id: number
          caption: string | null
          created_at: string
          deleted_at: string | null
          hidden_at: string | null
          hidden_by: string | null
          hidden_reason: string | null
          id: number
          photo_url: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          album_id: number
          caption?: string | null
          created_at?: string
          deleted_at?: string | null
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: number
          photo_url: string
          uploaded_by?: string | null
        }
        Update: {
          album_id?: number
          caption?: string | null
          created_at?: string
          deleted_at?: string | null
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: never
          photo_url?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "album_photos_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "albums"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "album_photos_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      albums: {
        Row: {
          category: string
          cover_url: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: number
          title: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          cover_url?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: number
          title: string
        }
        Update: {
          category?: string
          cover_url?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: never
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "albums_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      anonymous_questions: {
        Row: {
          answer: string | null
          answered_at: string | null
          asker_deleted_at: string | null
          asker_id: string
          created_at: string
          id: string
          is_public: boolean
          moderated_at: string | null
          moderated_by: string | null
          moderation_hidden: boolean
          moderation_note: string | null
          question: string
          recipient_deleted_at: string | null
          recipient_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          answered_at?: string | null
          asker_deleted_at?: string | null
          asker_id: string
          created_at?: string
          id?: string
          is_public?: boolean
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_hidden?: boolean
          moderation_note?: string | null
          question: string
          recipient_deleted_at?: string | null
          recipient_id: string
          status?: string
        }
        Update: {
          answer?: string | null
          answered_at?: string | null
          asker_deleted_at?: string | null
          asker_id?: string
          created_at?: string
          id?: string
          is_public?: boolean
          moderated_at?: string | null
          moderated_by?: string | null
          moderation_hidden?: boolean
          moderation_note?: string | null
          question?: string
          recipient_deleted_at?: string | null
          recipient_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "anonymous_questions_asker_id_fkey"
            columns: ["asker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anonymous_questions_moderated_by_fkey"
            columns: ["moderated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anonymous_questions_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_announcement_reads: {
        Row: {
          announcement_id: number
          profile_id: string
          read_at: string
        }
        ComputedFields: never
        Insert: {
          announcement_id: number
          profile_id: string
          read_at?: string
        }
        Update: {
          announcement_id?: number
          profile_id?: string
          read_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_announcement_reads_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "app_announcements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "app_announcement_reads_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_announcements: {
        Row: {
          action_label: string
          action_url: string | null
          body: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: number
          image_url: string | null
          is_published: boolean
          published_at: string | null
          show_popup: boolean
          starts_at: string | null
          title: string
          visual_style: string
        }
        ComputedFields: never
        Insert: {
          action_label?: string
          action_url?: string | null
          body: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: never
          image_url?: string | null
          is_published?: boolean
          published_at?: string | null
          show_popup?: boolean
          starts_at?: string | null
          title: string
          visual_style?: string
        }
        Update: {
          action_label?: string
          action_url?: string | null
          body?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: never
          image_url?: string | null
          is_published?: boolean
          published_at?: string | null
          show_popup?: boolean
          starts_at?: string | null
          title?: string
          visual_style?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_announcements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_auth_codes: {
        Row: {
          client_id: string
          code_challenge: string
          code_hash: string
          created_at: string
          enc_refresh_iv: string | null
          enc_refresh_token: string | null
          expires_at: string
          id: string
          redirect_uri: string
          scope: string
          state: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          client_id?: string
          code_challenge: string
          code_hash: string
          created_at?: string
          enc_refresh_iv?: string | null
          enc_refresh_token?: string | null
          expires_at: string
          id?: string
          redirect_uri: string
          scope?: string
          state: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          client_id?: string
          code_challenge?: string
          code_hash?: string
          created_at?: string
          enc_refresh_iv?: string | null
          enc_refresh_token?: string | null
          expires_at?: string
          id?: string
          redirect_uri?: string
          scope?: string
          state?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      app_click_events: {
        Row: {
          app: string
          app_version_code: number | null
          app_version_name: string | null
          client_platform: string
          created_at: string
          device_label: string
          event: string
          id: number
          profile_id: string | null
          source: string
          user_agent: string
        }
        ComputedFields: never
        Insert: {
          app: string
          app_version_code?: number | null
          app_version_name?: string | null
          client_platform?: string
          created_at?: string
          device_label?: string
          event: string
          id?: never
          profile_id?: string | null
          source?: string
          user_agent?: string
        }
        Update: {
          app?: string
          app_version_code?: number | null
          app_version_name?: string | null
          client_platform?: string
          created_at?: string
          device_label?: string
          event?: string
          id?: never
          profile_id?: string | null
          source?: string
          user_agent?: string
        }
        Relationships: []
      }
      app_releases: {
        Row: {
          apk_url: string
          force_update: boolean
          id: number
          min_code: number
          published_at: string
          published_by: string | null
          update_notes: string
          version_code: number
          version_name: string
        }
        ComputedFields: never
        Insert: {
          apk_url: string
          force_update?: boolean
          id?: never
          min_code?: number
          published_at?: string
          published_by?: string | null
          update_notes?: string
          version_code: number
          version_name: string
        }
        Update: {
          apk_url?: string
          force_update?: boolean
          id?: never
          min_code?: number
          published_at?: string
          published_by?: string | null
          update_notes?: string
          version_code?: number
          version_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_releases_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          id: number
          invite_code: string | null
          invite_code_hash: string | null
          invite_nickname: string | null
        }
        ComputedFields: never
        Insert: {
          id?: number
          invite_code?: string | null
          invite_code_hash?: string | null
          invite_nickname?: string | null
        }
        Update: {
          id?: number
          invite_code?: string | null
          invite_code_hash?: string | null
          invite_nickname?: string | null
        }
        Relationships: []
      }
      appeals: {
        Row: {
          admin_reply: string | null
          created_at: string
          handled_at: string | null
          handled_by: string | null
          id: number
          profile_id: string
          reason: string
          status: string
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          admin_reply?: string | null
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: never
          profile_id: string
          reason: string
          status?: string
          target_id: string
          target_type: string
        }
        Update: {
          admin_reply?: string | null
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: never
          profile_id?: string
          reason?: string
          status?: string
          target_id?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "appeals_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      approval_flow_progress: {
        Row: {
          created_at: string
          current_node_id: string | null
          flow_id: string | null
          history: NonNullable<Json>
          request_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_node_id?: string | null
          flow_id?: string | null
          history?: NonNullable<Json>
          request_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          current_node_id?: string | null
          flow_id?: string | null
          history?: NonNullable<Json>
          request_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "approval_flow_progress_flow_id_fkey"
            columns: ["flow_id"]
            isOneToOne: false
            referencedRelation: "approval_flows"
            referencedColumns: ["id"]
          },
        ]
      }
      approval_flows: {
        Row: {
          created_at: string
          created_by: string | null
          edges: NonNullable<Json>
          flow_type: string
          id: string
          is_enabled: boolean
          name: string
          nodes: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          edges?: NonNullable<Json>
          flow_type: string
          id?: string
          is_enabled?: boolean
          name: string
          nodes?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          edges?: NonNullable<Json>
          flow_type?: string
          id?: string
          is_enabled?: boolean
          name?: string
          nodes?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      authorized_request_queue: {
        Row: {
          confirmed_at: string | null
          confirmed_by: string | null
          consent_confirmed_at: string
          contact: string | null
          created_at: string
          description: string
          id: string
          profile_id: string
          request_date: string
          request_type: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string | null
          confirmed_by?: string | null
          consent_confirmed_at?: string
          contact?: string | null
          created_at?: string
          description: string
          id?: string
          profile_id: string
          request_date?: string
          request_type: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          confirmed_at?: string | null
          confirmed_by?: string | null
          consent_confirmed_at?: string
          contact?: string | null
          created_at?: string
          description?: string
          id?: string
          profile_id?: string
          request_date?: string
          request_type?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "authorized_request_queue_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      backup_logs: {
        Row: {
          created_at: string
          created_by: string | null
          id: number
          note: string | null
          scope: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: number
          note?: string | null
          scope: string
          status: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: never
          note?: string | null
          scope?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "backup_logs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      backup_runs: {
        Row: {
          detail: string
          file_path: string | null
          file_size: number | null
          finished_at: string | null
          id: number
          reconcile_ok: boolean | null
          sha256: string | null
          started_at: string
          status: string
          table_count: number | null
          total_rows: number | null
        }
        ComputedFields: never
        Insert: {
          detail?: string
          file_path?: string | null
          file_size?: number | null
          finished_at?: string | null
          id?: never
          reconcile_ok?: boolean | null
          sha256?: string | null
          started_at?: string
          status?: string
          table_count?: number | null
          total_rows?: number | null
        }
        Update: {
          detail?: string
          file_path?: string | null
          file_size?: number | null
          finished_at?: string | null
          id?: never
          reconcile_ok?: boolean | null
          sha256?: string | null
          started_at?: string
          status?: string
          table_count?: number | null
          total_rows?: number | null
        }
        Relationships: []
      }
      badges: {
        Row: {
          created_at: string
          description: string
          icon: string
          id: string
          level: number
          name: string
          rule: Json
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string
          icon?: string
          id?: string
          level?: number
          name: string
          rule: Json
        }
        Update: {
          created_at?: string
          description?: string
          icon?: string
          id?: string
          level?: number
          name?: string
          rule?: Json
        }
        Relationships: []
      }
      board_messages: {
        Row: {
          audience: string
          author_id: string | null
          content: string
          created_at: string
          deleted_at: string | null
          expires_at: string | null
          id: number
          is_admin_msg: boolean
          is_draft: boolean
          is_pinned: boolean
          popup_on_login: boolean
          popup_times: number
          publish_at: string | null
          title: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string
          author_id?: string | null
          content: string
          created_at?: string
          deleted_at?: string | null
          expires_at?: string | null
          id?: number
          is_admin_msg?: boolean
          is_draft?: boolean
          is_pinned?: boolean
          popup_on_login?: boolean
          popup_times?: number
          publish_at?: string | null
          title?: string | null
        }
        Update: {
          audience?: string
          author_id?: string | null
          content?: string
          created_at?: string
          deleted_at?: string | null
          expires_at?: string | null
          id?: never
          is_admin_msg?: boolean
          is_draft?: boolean
          is_pinned?: boolean
          popup_on_login?: boolean
          popup_times?: number
          publish_at?: string | null
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "board_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      board_reads: {
        Row: {
          last_seen_at: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          last_seen_at?: string
          profile_id: string
        }
        Update: {
          last_seen_at?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "board_reads_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      broadcast_deliveries: {
        Row: {
          broadcast_id: number
          click_count: number
          clicked_at: string | null
          created_at: string
          dismissed_at: string | null
          first_viewed_at: string | null
          last_viewed_at: string | null
          user_id: string
          view_count: number
        }
        ComputedFields: never
        Insert: {
          broadcast_id: number
          click_count?: number
          clicked_at?: string | null
          created_at?: string
          dismissed_at?: string | null
          first_viewed_at?: string | null
          last_viewed_at?: string | null
          user_id: string
          view_count?: number
        }
        Update: {
          broadcast_id?: number
          click_count?: number
          clicked_at?: string | null
          created_at?: string
          dismissed_at?: string | null
          first_viewed_at?: string | null
          last_viewed_at?: string | null
          user_id?: string
          view_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "broadcast_deliveries_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "admin_broadcasts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "broadcast_deliveries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      broadcast_receipts: {
        Row: {
          answer: string | null
          broadcast_id: number
          region: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          broadcast_id: number
          region?: string | null
          status: string
          updated_at?: string
          user_id: string
        }
        Update: {
          answer?: string | null
          broadcast_id?: number
          region?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "broadcast_receipts_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "admin_broadcasts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "broadcast_receipts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      broadcast_templates: {
        Row: {
          audience: string
          body: string | null
          created_at: string
          created_by: string | null
          id: number
          kind: string
          name: string
          options: NonNullable<Json>
          title: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string
          body?: string | null
          created_at?: string
          created_by?: string | null
          id?: never
          kind: string
          name: string
          options?: NonNullable<Json>
          title?: string | null
        }
        Update: {
          audience?: string
          body?: string | null
          created_at?: string
          created_by?: string | null
          id?: never
          kind?: string
          name?: string
          options?: NonNullable<Json>
          title?: string | null
        }
        Relationships: []
      }
      capsule_reads: {
        Row: {
          capsule_id: number
          profile_id: string
          read_at: string
        }
        ComputedFields: never
        Insert: {
          capsule_id: number
          profile_id: string
          read_at?: string
        }
        Update: {
          capsule_id?: number
          profile_id?: string
          read_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "capsule_reads_capsule_id_fkey"
            columns: ["capsule_id"]
            isOneToOne: false
            referencedRelation: "time_capsules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "capsule_reads_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_message_mentions: {
        Row: {
          created_at: string
          mentioned_profile_id: string
          message_id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          mentioned_profile_id: string
          message_id: number
        }
        Update: {
          created_at?: string
          mentioned_profile_id?: string
          message_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "chat_message_mentions_mentioned_profile_id_fkey"
            columns: ["mentioned_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_message_mentions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_room_mutes: {
        Row: {
          created_at: string
          expires_at: string | null
          id: string
          muted_by: string | null
          profile_id: string
          reason: string
          revoked_at: string | null
          revoked_by: string | null
          room_id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          id?: string
          muted_by?: string | null
          profile_id: string
          reason: string
          revoked_at?: string | null
          revoked_by?: string | null
          room_id: number
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          id?: string
          muted_by?: string | null
          profile_id?: string
          reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
          room_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "chat_room_mutes_muted_by_fkey"
            columns: ["muted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_room_mutes_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_room_mutes_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_room_mutes_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_room_reads: {
        Row: {
          message_id: number
          profile_id: string
          read_at: string
        }
        ComputedFields: never
        Insert: {
          message_id: number
          profile_id: string
          read_at?: string
        }
        Update: {
          message_id?: number
          profile_id?: string
          read_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_room_reads_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_room_reads_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      comments: {
        Row: {
          author_id: string
          content: string
          created_at: string
          deleted_at: string | null
          hidden_at: string | null
          hidden_by: string | null
          hidden_reason: string | null
          id: number
          moderation_status: string
          post_id: number
        }
        ComputedFields: never
        Insert: {
          author_id: string
          content: string
          created_at?: string
          deleted_at?: string | null
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: number
          moderation_status?: string
          post_id: number
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string
          deleted_at?: string | null
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: never
          moderation_status?: string
          post_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_hides: {
        Row: {
          conversation_id: number
          hidden_at: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: number
          hidden_at?: string
          profile_id: string
        }
        Update: {
          conversation_id?: number
          hidden_at?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_hides_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_hides_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_members: {
        Row: {
          chat_background: string
          conversation_id: number
          joined_at: string
          last_read_message_id: number | null
          last_receipt_message_id: number | null
          member_role: string
          muted: boolean
          pinned_at: string | null
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          chat_background?: string
          conversation_id: number
          joined_at?: string
          last_read_message_id?: number | null
          last_receipt_message_id?: number | null
          member_role?: string
          muted?: boolean
          pinned_at?: string | null
          profile_id: string
        }
        Update: {
          chat_background?: string
          conversation_id?: number
          joined_at?: string
          last_read_message_id?: number | null
          last_receipt_message_id?: number | null
          member_role?: string
          muted?: boolean
          pinned_at?: string | null
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_members_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_members_last_read_message_id_fkey"
            columns: ["last_read_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_members_last_receipt_message_id_fkey"
            columns: ["last_receipt_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_members_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          conversation_type: string
          created_at: string
          created_by: string | null
          disappearing_mode: string
          disappearing_seconds: number | null
          disappearing_started_at: string | null
          dissolved_at: string | null
          dissolved_by: string | null
          group_avatar_path: string | null
          group_name: string | null
          id: number
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          conversation_type?: string
          created_at?: string
          created_by?: string | null
          disappearing_mode?: string
          disappearing_seconds?: number | null
          disappearing_started_at?: string | null
          dissolved_at?: string | null
          dissolved_by?: string | null
          group_avatar_path?: string | null
          group_name?: string | null
          id?: number
          updated_at?: string
          visibility?: string
        }
        Update: {
          conversation_type?: string
          created_at?: string
          created_by?: string | null
          disappearing_mode?: string
          disappearing_seconds?: number | null
          disappearing_started_at?: string | null
          dissolved_at?: string | null
          dissolved_by?: string | null
          group_avatar_path?: string | null
          group_name?: string | null
          id?: number
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_dissolved_by_fkey"
            columns: ["dissolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      couple_quiz_sessions: {
        Row: {
          answers: NonNullable<Json>
          created_at: string
          current_index: number
          finished_at: string | null
          from_name: string
          id: string
          started_at: string | null
          status: string
          to_name: string
          total_seconds: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answers?: NonNullable<Json>
          created_at?: string
          current_index?: number
          finished_at?: string | null
          from_name?: string
          id: string
          started_at?: string | null
          status?: string
          to_name?: string
          total_seconds?: number | null
          updated_at?: string
        }
        Update: {
          answers?: NonNullable<Json>
          created_at?: string
          current_index?: number
          finished_at?: string | null
          from_name?: string
          id?: string
          started_at?: string | null
          status?: string
          to_name?: string
          total_seconds?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      email_delivery_logs: {
        Row: {
          actor_id: string | null
          attempt_count: number
          category: string
          claim_token: string | null
          created_at: string
          error_code: string | null
          event_key: string
          id: number
          provider: string
          provider_message_id: string | null
          recipient_user_id: string | null
          reference_id: string | null
          source: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          attempt_count?: number
          category: string
          claim_token?: string | null
          created_at?: string
          error_code?: string | null
          event_key: string
          id?: number
          provider?: string
          provider_message_id?: string | null
          recipient_user_id?: string | null
          reference_id?: string | null
          source: string
          status?: string
          updated_at?: string
        }
        Update: {
          actor_id?: string | null
          attempt_count?: number
          category?: string
          claim_token?: string | null
          created_at?: string
          error_code?: string | null
          event_key?: string
          id?: number
          provider?: string
          provider_message_id?: string | null
          recipient_user_id?: string | null
          reference_id?: string | null
          source?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      event_regs: {
        Row: {
          checked_in_at: string | null
          created_at: string
          event_id: number
          profile_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          checked_in_at?: string | null
          created_at?: string
          event_id: number
          profile_id: string
          status?: string
        }
        Update: {
          checked_in_at?: string | null
          created_at?: string
          event_id?: number
          profile_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_regs_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_regs_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          capacity: number | null
          created_at: string
          created_by: string | null
          description: string | null
          ends_at: string | null
          event_at: string | null
          id: number
          location: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          capacity?: number | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          event_at?: string | null
          id?: number
          location?: string | null
          title: string
        }
        Update: {
          capacity?: number | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          event_at?: string | null
          id?: never
          location?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      excel_import_field_specs: {
        Row: {
          field_key: string
          format: string
          header: string
          kind: string
          max_length: number | null
          note: string
          options: NonNullable<Json>
          required: boolean
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          field_key: string
          format?: string
          header: string
          kind: string
          max_length?: number | null
          note?: string
          options?: NonNullable<Json>
          required?: boolean
          sort_order?: number
        }
        Update: {
          field_key?: string
          format?: string
          header?: string
          kind?: string
          max_length?: number | null
          note?: string
          options?: NonNullable<Json>
          required?: boolean
          sort_order?: number
        }
        Relationships: []
      }
      favorites: {
        Row: {
          created_at: string
          profile_id: string
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          profile_id: string
          target_id: string
          target_type: string
        }
        Update: {
          created_at?: string
          profile_id?: string
          target_id?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "favorites_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      feedbacks: {
        Row: {
          admin_note: string | null
          contact: string | null
          content: string
          created_at: string
          handled_at: string | null
          handled_by: string | null
          id: number
          kind: string
          name: string | null
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          contact?: string | null
          content: string
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: number
          kind?: string
          name?: string | null
          status?: string
          user_id?: string | null
        }
        Update: {
          admin_note?: string | null
          contact?: string | null
          content?: string
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: number
          kind?: string
          name?: string | null
          status?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feedbacks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      friendships: {
        Row: {
          addressee: string
          created_at: string
          id: number
          requester: string
          status: string
        }
        ComputedFields: never
        Insert: {
          addressee: string
          created_at?: string
          id?: number
          requester: string
          status?: string
        }
        Update: {
          addressee?: string
          created_at?: string
          id?: number
          requester?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "friendships_addressee_fkey"
            columns: ["addressee"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friendships_requester_fkey"
            columns: ["requester"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      game_profiles: {
        Row: {
          created_at: string
          game_name: string
          game_uid: string | null
          id: number
          profile_id: string
          rank: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          game_name: string
          game_uid?: string | null
          id?: number
          profile_id: string
          rank?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          game_name?: string
          game_uid?: string | null
          id?: number
          profile_id?: string
          rank?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_profiles_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_profiles_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      greetings: {
        Row: {
          author_id: string
          content: string
          created_at: string
          deleted_at: string | null
          id: number
          target_id: string | null
        }
        ComputedFields: never
        Insert: {
          author_id: string
          content: string
          created_at?: string
          deleted_at?: string | null
          id?: number
          target_id?: string | null
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: never
          target_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "greetings_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "greetings_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hot_snippets: {
        Row: {
          code: string
          created_at: string
          id: number
          language: string
          source_name: string
          source_url: string | null
          summary: string
          title: string
          views: number
          window_views: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: number
          language?: string
          source_name?: string
          source_url?: string | null
          summary?: string
          title: string
          views?: number
          window_views?: number
        }
        Update: {
          code?: string
          created_at?: string
          id?: never
          language?: string
          source_name?: string
          source_url?: string | null
          summary?: string
          title?: string
          views?: number
          window_views?: number
        }
        Relationships: []
      }
      invite_codes: {
        Row: {
          active: boolean
          code_hash: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: number
          max_uses: number | null
          nickname: string | null
          role: string
          use_count: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code_hash: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: number
          max_uses?: number | null
          nickname?: string | null
          role?: string
          use_count?: number
        }
        Update: {
          active?: boolean
          code_hash?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: number
          max_uses?: number | null
          nickname?: string | null
          role?: string
          use_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "invite_codes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      known_devices: {
        Row: {
          device_type: string
          first_seen_at: string
          id: string
          ip_network: string | null
          last_seen_at: string
          muted: boolean
          ua_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          device_type?: string
          first_seen_at?: string
          id?: string
          ip_network?: string | null
          last_seen_at?: string
          muted?: boolean
          ua_hash: string
          user_id: string
        }
        Update: {
          device_type?: string
          first_seen_at?: string
          id?: string
          ip_network?: string | null
          last_seen_at?: string
          muted?: boolean
          ua_hash?: string
          user_id?: string
        }
        Relationships: []
      }
      location_geocode_cache: {
        Row: {
          created_at: string
          expires_at: string
          location_key: string
          location_label: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          location_key: string
          location_label: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          location_key?: string
          location_label?: string
        }
        Relationships: []
      }
      location_geocode_rate_limit: {
        Row: {
          last_request_at: string
          singleton: boolean
        }
        ComputedFields: never
        Insert: {
          last_request_at?: string
          singleton?: boolean
        }
        Update: {
          last_request_at?: string
          singleton?: boolean
        }
        Relationships: []
      }
      login_device_events: {
        Row: {
          created_at: string
          device_id: string | null
          device_type: string
          email_sent: boolean
          handled_at: string | null
          handled_by: string | null
          handled_note: string | null
          id: number
          ip_network: string | null
          status: string
          ua_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_id?: string | null
          device_type?: string
          email_sent?: boolean
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: never
          ip_network?: string | null
          status?: string
          ua_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          device_id?: string | null
          device_type?: string
          email_sent?: boolean
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: never
          ip_network?: string | null
          status?: string
          ua_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "login_device_events_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "known_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      login_revoke_tokens: {
        Row: {
          created_at: string
          event_id: number | null
          expires_at: string
          id: string
          token_hash: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id?: number | null
          expires_at: string
          id?: string
          token_hash: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          event_id?: number | null
          expires_at?: string
          id?: string
          token_hash?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "login_revoke_tokens_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "login_device_events"
            referencedColumns: ["id"]
          },
        ]
      }
      love_wall_comments: {
        Row: {
          author_id: string
          content: string
          created_at: string
          deleted_at: string | null
          id: string
          post_id: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          content: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          post_id: string
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          post_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "love_wall_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "love_wall_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "love_wall_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      love_wall_media: {
        Row: {
          created_at: string
          id: string
          kind: string
          path: string
          post_id: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          path: string
          post_id: string
          sort?: number
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          path?: string
          post_id?: string
          sort?: number
        }
        Relationships: [
          {
            foreignKeyName: "love_wall_media_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "love_wall_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      love_wall_posts: {
        Row: {
          author_id: string
          category: string
          content: string
          created_at: string
          id: string
          is_anonymous: boolean
          recipient_id: string | null
          recipient_name: string | null
          recipient_notified_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          category?: string
          content: string
          created_at?: string
          id?: string
          is_anonymous?: boolean
          recipient_id?: string | null
          recipient_name?: string | null
          recipient_notified_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          category?: string
          content?: string
          created_at?: string
          id?: string
          is_anonymous?: boolean
          recipient_id?: string | null
          recipient_name?: string | null
          recipient_notified_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "love_wall_posts_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      maintenance_notification_logs: {
        Row: {
          actor_id: string | null
          created_at: string
          error_code: string | null
          id: number
          kind: string
          provider_message_id: string | null
          status: string
          subscriber_email: string
          subscriber_id: number | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          error_code?: string | null
          id?: never
          kind: string
          provider_message_id?: string | null
          status: string
          subscriber_email: string
          subscriber_id?: number | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          error_code?: string | null
          id?: never
          kind?: string
          provider_message_id?: string | null
          status?: string
          subscriber_email?: string
          subscriber_id?: number | null
        }
        Relationships: []
      }
      maintenance_notify_emails: {
        Row: {
          confirmed_at: string | null
          created_at: string
          email: string
          id: number
          token: string
          unsubscribed_at: string | null
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string | null
          created_at?: string
          email: string
          id?: never
          token: string
          unsubscribed_at?: string | null
        }
        Update: {
          confirmed_at?: string | null
          created_at?: string
          email?: string
          id?: never
          token?: string
          unsubscribed_at?: string | null
        }
        Relationships: []
      }
      member_badges: {
        Row: {
          badge_id: string
          profile_id: string
          unlocked_at: string
        }
        ComputedFields: never
        Insert: {
          badge_id: string
          profile_id: string
          unlocked_at?: string
        }
        Update: {
          badge_id?: string
          profile_id?: string
          unlocked_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_badges_badge_id_fkey"
            columns: ["badge_id"]
            isOneToOne: false
            referencedRelation: "badges"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "member_badges_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      member_presence: {
        Row: {
          app_version_code: number | null
          app_version_name: string | null
          client: string | null
          client_platform: string
          device: string | null
          location: string | null
          location_consented_at: string | null
          location_share_enabled: boolean
          profile_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          app_version_code?: number | null
          app_version_name?: string | null
          client?: string | null
          client_platform?: string
          device?: string | null
          location?: string | null
          location_consented_at?: string | null
          location_share_enabled?: boolean
          profile_id: string
          updated_at?: string
        }
        Update: {
          app_version_code?: number | null
          app_version_name?: string | null
          client?: string | null
          client_platform?: string
          device?: string | null
          location?: string | null
          location_consented_at?: string | null
          location_share_enabled?: boolean
          profile_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_presence_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      member_segments: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_enabled: boolean
          is_preset: boolean
          name: string
          rules: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_enabled?: boolean
          is_preset?: boolean
          name: string
          rules: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_enabled?: boolean
          is_preset?: boolean
          name?: string
          rules?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      message_reactions: {
        Row: {
          created_at: string
          message_id: number
          profile_id: string
          reaction: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          message_id: number
          profile_id: string
          reaction: string
        }
        Update: {
          created_at?: string
          message_id?: number
          profile_id?: string
          reaction?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reactions_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string
          conversation_id: number
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          expires_at: string | null
          forwarded_from_message_id: number | null
          forwarded_from_name: string | null
          forwarded_from_sender_id: string | null
          id: number
          recalled_at: string | null
          recalled_by: string | null
          reply_to_id: number | null
          sender_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          conversation_id: number
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          expires_at?: string | null
          forwarded_from_message_id?: number | null
          forwarded_from_name?: string | null
          forwarded_from_sender_id?: string | null
          id?: number
          recalled_at?: string | null
          recalled_by?: string | null
          reply_to_id?: number | null
          sender_id: string
        }
        Update: {
          body?: string
          conversation_id?: number
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          expires_at?: string | null
          forwarded_from_message_id?: number | null
          forwarded_from_name?: string | null
          forwarded_from_sender_id?: string | null
          id?: number
          recalled_at?: string | null
          recalled_by?: string | null
          reply_to_id?: number | null
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_forwarded_from_message_id_fkey"
            columns: ["forwarded_from_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_forwarded_from_sender_id_fkey"
            columns: ["forwarded_from_sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_recalled_by_fkey"
            columns: ["recalled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_hits: {
        Row: {
          action: string
          author_id: string | null
          created_at: string
          id: number
          matched_word: string | null
          prev_status: string | null
          resolved_at: string | null
          resolved_by: string | null
          source_id: string | null
          source_kind: string
        }
        ComputedFields: never
        Insert: {
          action: string
          author_id?: string | null
          created_at?: string
          id?: never
          matched_word?: string | null
          prev_status?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          source_id?: string | null
          source_kind: string
        }
        Update: {
          action?: string
          author_id?: string | null
          created_at?: string
          id?: never
          matched_word?: string | null
          prev_status?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          source_id?: string | null
          source_kind?: string
        }
        Relationships: []
      }
      music_download_logs: {
        Row: {
          artist: string
          created_at: string
          device_label: string
          error: string | null
          file_size: number | null
          id: number
          site_user_id: string | null
          site_username: string | null
          song_id: string
          song_name: string
          source: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          artist?: string
          created_at?: string
          device_label?: string
          error?: string | null
          file_size?: number | null
          id?: never
          site_user_id?: string | null
          site_username?: string | null
          song_id: string
          song_name?: string
          source?: string | null
          status: string
        }
        Update: {
          artist?: string
          created_at?: string
          device_label?: string
          error?: string | null
          file_size?: number | null
          id?: never
          site_user_id?: string | null
          site_username?: string | null
          song_id?: string
          song_name?: string
          source?: string | null
          status?: string
        }
        Relationships: []
      }
      music_provider_links: {
        Row: {
          account_id: string | null
          avatar_url: string | null
          bound_at: string | null
          credential_ciphertext: string
          credential_iv: string
          key_version: number
          nickname: string | null
          provider: string
          site_user_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          avatar_url?: string | null
          bound_at?: string | null
          credential_ciphertext: string
          credential_iv: string
          key_version?: number
          nickname?: string | null
          provider: string
          site_user_id: string
          updated_at?: string
        }
        Update: {
          account_id?: string | null
          avatar_url?: string | null
          bound_at?: string | null
          credential_ciphertext?: string
          credential_iv?: string
          key_version?: number
          nickname?: string | null
          provider?: string
          site_user_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      music_shared_accounts: {
        Row: {
          account_id: string | null
          allow_download: boolean
          allow_preview: boolean
          avatar_url: string | null
          bound_at: string | null
          bound_by: string | null
          credential_ciphertext: string
          credential_iv: string
          enabled: boolean
          key_version: number
          last_used_at: string | null
          nickname: string | null
          provider: string
          updated_at: string
          usage_download: number
          usage_preview: number
          usage_search: number
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          allow_download?: boolean
          allow_preview?: boolean
          avatar_url?: string | null
          bound_at?: string | null
          bound_by?: string | null
          credential_ciphertext: string
          credential_iv: string
          enabled?: boolean
          key_version?: number
          last_used_at?: string | null
          nickname?: string | null
          provider: string
          updated_at?: string
          usage_download?: number
          usage_preview?: number
          usage_search?: number
        }
        Update: {
          account_id?: string | null
          allow_download?: boolean
          allow_preview?: boolean
          avatar_url?: string | null
          bound_at?: string | null
          bound_by?: string | null
          credential_ciphertext?: string
          credential_iv?: string
          enabled?: boolean
          key_version?: number
          last_used_at?: string | null
          nickname?: string | null
          provider?: string
          updated_at?: string
          usage_download?: number
          usage_preview?: number
          usage_search?: number
        }
        Relationships: []
      }
      musicdl_app_releases: {
        Row: {
          apk_url: string
          force_update: boolean
          id: number
          min_code: number
          published_at: string
          published_by: string | null
          update_notes: string
          version_code: number
          version_name: string
        }
        ComputedFields: never
        Insert: {
          apk_url: string
          force_update?: boolean
          id?: never
          min_code?: number
          published_at?: string
          published_by?: string | null
          update_notes?: string
          version_code: number
          version_name: string
        }
        Update: {
          apk_url?: string
          force_update?: boolean
          id?: never
          min_code?: number
          published_at?: string
          published_by?: string | null
          update_notes?: string
          version_code?: number
          version_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "musicdl_app_releases_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      native_app_releases: {
        Row: {
          apk_sha256: string
          apk_url: string
          file_size_bytes: number
          force_update: boolean
          id: number
          min_code: number
          published_at: string
          published_by: string | null
          update_notes: string
          version_code: number
          version_name: string
        }
        ComputedFields: never
        Insert: {
          apk_sha256: string
          apk_url: string
          file_size_bytes: number
          force_update?: boolean
          id?: never
          min_code?: number
          published_at?: string
          published_by?: string | null
          update_notes?: string
          version_code: number
          version_name: string
        }
        Update: {
          apk_sha256?: string
          apk_url?: string
          file_size_bytes?: number
          force_update?: boolean
          id?: never
          min_code?: number
          published_at?: string
          published_by?: string | null
          update_notes?: string
          version_code?: number
          version_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "native_app_releases_published_by_fkey"
            columns: ["published_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      netease_account_links: {
        Row: {
          avatar_url: string
          cookie_ciphertext: string
          cookie_iv: string
          created_at: string
          key_version: number
          last_verified_at: string | null
          netease_user_id: string
          nickname: string
          site_user_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string
          cookie_ciphertext: string
          cookie_iv: string
          created_at?: string
          key_version?: number
          last_verified_at?: string | null
          netease_user_id: string
          nickname?: string
          site_user_id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string
          cookie_ciphertext?: string
          cookie_iv?: string
          created_at?: string
          key_version?: number
          last_verified_at?: string | null
          netease_user_id?: string
          nickname?: string
          site_user_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: number
          is_read: boolean
          link: string | null
          profile_id: string
          title: string
          type: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          id?: number
          is_read?: boolean
          link?: string | null
          profile_id: string
          title: string
          type?: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: never
          is_read?: boolean
          link?: string | null
          profile_id?: string
          title?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      page_views: {
        Row: {
          page_key: string
          updated_at: string
          views: number
        }
        ComputedFields: never
        Insert: {
          page_key: string
          updated_at?: string
          views?: number
        }
        Update: {
          page_key?: string
          updated_at?: string
          views?: number
        }
        Relationships: []
      }
      patrol_runs: {
        Row: {
          auto_handled: number
          id: number
          new_posts: number
          pending_manual: number
          ran_at: string
          summary: string
        }
        ComputedFields: never
        Insert: {
          auto_handled?: number
          id?: never
          new_posts?: number
          pending_manual?: number
          ran_at?: string
          summary?: string
        }
        Update: {
          auto_handled?: number
          id?: never
          new_posts?: number
          pending_manual?: number
          ran_at?: string
          summary?: string
        }
        Relationships: []
      }
      point_ledger: {
        Row: {
          actor_id: string | null
          created_at: string
          id: number
          points: number
          profile_id: string
          reason: string
          ref_id: number | null
          ref_type: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          id?: never
          points: number
          profile_id: string
          reason: string
          ref_id?: number | null
          ref_type?: string | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          id?: never
          points?: number
          profile_id?: string
          reason?: string
          ref_id?: number | null
          ref_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "point_ledger_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "point_ledger_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      post_impression_options: {
        Row: {
          id: number
          label: string
          position: number
          post_id: number
        }
        ComputedFields: never
        Insert: {
          id?: number
          label: string
          position: number
          post_id: number
        }
        Update: {
          id?: number
          label?: string
          position?: number
          post_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "post_impression_options_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "post_impression_polls"
            referencedColumns: ["post_id"]
          },
        ]
      }
      post_impression_polls: {
        Row: {
          author_id: string
          created_at: string
          post_id: number
          question: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          created_at?: string
          post_id: number
          question: string
        }
        Update: {
          author_id?: string
          created_at?: string
          post_id?: number
          question?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_impression_polls_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_impression_polls_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: true
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_impression_votes: {
        Row: {
          created_at: string
          option_id: number
          post_id: number
          voter_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          option_id: number
          post_id: number
          voter_id: string
        }
        Update: {
          created_at?: string
          option_id?: number
          post_id?: number
          voter_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_impression_votes_option_fk"
            columns: ["post_id", "option_id"]
            isOneToOne: false
            referencedRelation: "post_impression_options"
            referencedColumns: ["post_id", "id"]
          },
          {
            foreignKeyName: "post_impression_votes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "post_impression_polls"
            referencedColumns: ["post_id"]
          },
          {
            foreignKeyName: "post_impression_votes_voter_id_fkey"
            columns: ["voter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      post_likes: {
        Row: {
          created_at: string
          post_id: number
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          post_id: number
          profile_id: string
        }
        Update: {
          created_at?: string
          post_id?: number
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "post_likes_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          author_id: string
          content: string
          created_at: string
          deleted_at: string | null
          hidden_at: string | null
          hidden_by: string | null
          hidden_reason: string | null
          id: number
          image_url: string | null
          is_featured: boolean
          moderation_status: string
          pinned_at: string | null
          section: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          content: string
          created_at?: string
          deleted_at?: string | null
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: number
          image_url?: string | null
          is_featured?: boolean
          moderation_status?: string
          pinned_at?: string | null
          section?: string
        }
        Update: {
          author_id?: string
          content?: string
          created_at?: string
          deleted_at?: string | null
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: never
          image_url?: string | null
          is_featured?: boolean
          moderation_status?: string
          pinned_at?: string | null
          section?: string
        }
        Relationships: [
          {
            foreignKeyName: "posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_contacts: {
        Row: {
          contact: string | null
          game_id: string | null
          profile_id: string
          social: string | null
        }
        ComputedFields: never
        Insert: {
          contact?: string | null
          game_id?: string | null
          profile_id: string
          social?: string | null
        }
        Update: {
          contact?: string | null
          game_id?: string | null
          profile_id?: string
          social?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profile_contacts_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_emails: {
        Row: {
          email: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          email: string
          profile_id: string
        }
        Update: {
          email?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_emails_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_notification_preferences: {
        Row: {
          preferences: NonNullable<Json>
          profile_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          preferences?: NonNullable<Json>
          profile_id: string
          updated_at?: string
        }
        Update: {
          preferences?: NonNullable<Json>
          profile_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_notification_preferences_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_privacy: {
        Row: {
          hide_love_wall_name: boolean
          profile_id: string
          show_age: boolean
          show_avatar: boolean
          show_bio: boolean
          show_contact: boolean
          show_game_id: boolean
          show_game_profile: boolean
          show_hobbies: boolean
          show_name: boolean
          show_personality: boolean
          show_signature: boolean
          show_social: boolean
          show_title: boolean
        }
        ComputedFields: never
        Insert: {
          hide_love_wall_name?: boolean
          profile_id: string
          show_age?: boolean
          show_avatar?: boolean
          show_bio?: boolean
          show_contact?: boolean
          show_game_id?: boolean
          show_game_profile?: boolean
          show_hobbies?: boolean
          show_name?: boolean
          show_personality?: boolean
          show_signature?: boolean
          show_social?: boolean
          show_title?: boolean
        }
        Update: {
          hide_love_wall_name?: boolean
          profile_id?: string
          show_age?: boolean
          show_avatar?: boolean
          show_bio?: boolean
          show_contact?: boolean
          show_game_id?: boolean
          show_game_profile?: boolean
          show_hobbies?: boolean
          show_name?: boolean
          show_personality?: boolean
          show_signature?: boolean
          show_social?: boolean
          show_title?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "profile_privacy_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          age: number | null
          avatar_path: string | null
          bio: string | null
          created_at: string
          display_name: string | null
          hobbies: string | null
          id: string
          intro_video_path: string | null
          intro_video_status: string
          joined: boolean
          personality: string | null
          phone: string | null
          profile_title: string | null
          real_name: string | null
          role: string
          signature: string | null
          theme: NonNullable<Json>
          username: string
        }
        ComputedFields: never
        Insert: {
          age?: number | null
          avatar_path?: string | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          hobbies?: string | null
          id: string
          intro_video_path?: string | null
          intro_video_status?: string
          joined?: boolean
          personality?: string | null
          phone?: string | null
          profile_title?: string | null
          real_name?: string | null
          role?: string
          signature?: string | null
          theme?: NonNullable<Json>
          username: string
        }
        Update: {
          age?: number | null
          avatar_path?: string | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          hobbies?: string | null
          id?: string
          intro_video_path?: string | null
          intro_video_status?: string
          joined?: boolean
          personality?: string | null
          phone?: string | null
          profile_title?: string | null
          real_name?: string | null
          role?: string
          signature?: string | null
          theme?: NonNullable<Json>
          username?: string
        }
        Relationships: []
      }
      record_versions: {
        Row: {
          actor: string | null
          after_data: Json | null
          before_data: Json | null
          created_at: string
          diff: NonNullable<Json>
          id: number
          operation: string
          target_id: string
          target_table: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          diff?: NonNullable<Json>
          id?: never
          operation: string
          target_id: string
          target_table: string
        }
        Update: {
          actor?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          diff?: NonNullable<Json>
          id?: never
          operation?: string
          target_id?: string
          target_table?: string
        }
        Relationships: []
      }
      recruit_applications: {
        Row: {
          admin_note: string
          created_at: string
          email_sent_at: string | null
          email_status: string
          experience: string
          id: number
          interview_at: string | null
          interview_note: string
          intro: string
          name: string
          phone: string
          position_id: number
          qq_email: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string
          created_at?: string
          email_sent_at?: string | null
          email_status?: string
          experience?: string
          id?: never
          interview_at?: string | null
          interview_note?: string
          intro?: string
          name: string
          phone?: string
          position_id: number
          qq_email: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          admin_note?: string
          created_at?: string
          email_sent_at?: string | null
          email_status?: string
          experience?: string
          id?: never
          interview_at?: string | null
          interview_note?: string
          intro?: string
          name?: string
          phone?: string
          position_id?: number
          qq_email?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "recruit_applications_position_id_fkey"
            columns: ["position_id"]
            isOneToOne: false
            referencedRelation: "recruit_positions"
            referencedColumns: ["id"]
          },
        ]
      }
      recruit_position_requests: {
        Row: {
          admin_note: string
          created_at: string
          created_position_id: number | null
          department: string
          description: string
          id: number
          qq_email: string
          reviewed_at: string | null
          reviewed_by: string | null
          salary_max: number | null
          salary_min: number | null
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string
          created_at?: string
          created_position_id?: number | null
          department?: string
          description?: string
          id?: never
          qq_email: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          salary_max?: number | null
          salary_min?: number | null
          status?: string
          title: string
        }
        Update: {
          admin_note?: string
          created_at?: string
          created_position_id?: number | null
          department?: string
          description?: string
          id?: never
          qq_email?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          salary_max?: number | null
          salary_min?: number | null
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "recruit_position_requests_created_position_id_fkey"
            columns: ["created_position_id"]
            isOneToOne: false
            referencedRelation: "recruit_positions"
            referencedColumns: ["id"]
          },
        ]
      }
      recruit_positions: {
        Row: {
          created_at: string
          department: string
          description: string
          holder_names: string[]
          id: number
          is_open: boolean
          quota: number
          requirements: string
          salary_max: number | null
          salary_min: number | null
          sort_order: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          department?: string
          description?: string
          holder_names?: string[]
          id?: never
          is_open?: boolean
          quota?: number
          requirements?: string
          salary_max?: number | null
          salary_min?: number | null
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          department?: string
          description?: string
          holder_names?: string[]
          id?: never
          is_open?: boolean
          quota?: number
          requirements?: string
          salary_max?: number | null
          salary_min?: number | null
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      recruit_progress_challenges: {
        Row: {
          attempt_count: number
          code_hash: string
          created_at: string
          expires_at: string
          last_sent_at: string
          qq_email: string
          send_count: number
          send_window_started_at: string
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number
          code_hash: string
          created_at?: string
          expires_at: string
          last_sent_at: string
          qq_email: string
          send_count?: number
          send_window_started_at?: string
        }
        Update: {
          attempt_count?: number
          code_hash?: string
          created_at?: string
          expires_at?: string
          last_sent_at?: string
          qq_email?: string
          send_count?: number
          send_window_started_at?: string
        }
        Relationships: []
      }
      report_send_logs: {
        Row: {
          error_message: string | null
          id: string
          is_urgent: boolean
          opened_at: string | null
          recipient_email: string
          report_date: string | null
          report_type: string
          retry_count: number
          sent_at: string
          status: string
          subscription_id: string | null
          summary: Json | null
        }
        ComputedFields: never
        Insert: {
          error_message?: string | null
          id?: string
          is_urgent?: boolean
          opened_at?: string | null
          recipient_email: string
          report_date?: string | null
          report_type: string
          retry_count?: number
          sent_at?: string
          status?: string
          subscription_id?: string | null
          summary?: Json | null
        }
        Update: {
          error_message?: string | null
          id?: string
          is_urgent?: boolean
          opened_at?: string | null
          recipient_email?: string
          report_date?: string | null
          report_type?: string
          retry_count?: number
          sent_at?: string
          status?: string
          subscription_id?: string | null
          summary?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "report_send_logs_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "report_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      report_subscriptions: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_enabled: boolean
          last_sent_at: string | null
          report_type: string
          send_day: number | null
          send_time: string
          send_weekday: number | null
          subscriber_email: string
          subscriber_user_id: string | null
          threshold_enabled: boolean
          threshold_multiplier: number
          unsubscribe_token: string
          unsubscribed_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_enabled?: boolean
          last_sent_at?: string | null
          report_type: string
          send_day?: number | null
          send_time?: string
          send_weekday?: number | null
          subscriber_email: string
          subscriber_user_id?: string | null
          threshold_enabled?: boolean
          threshold_multiplier?: number
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_enabled?: boolean
          last_sent_at?: string | null
          report_type?: string
          send_day?: number | null
          send_time?: string
          send_weekday?: number | null
          subscriber_email?: string
          subscriber_user_id?: string | null
          threshold_enabled?: boolean
          threshold_multiplier?: number
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      reports: {
        Row: {
          created_at: string
          handle_note: string | null
          handled_at: string | null
          handled_by: string | null
          id: number
          reason: string
          reporter_id: string | null
          status: string
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          handle_note?: string | null
          handled_at?: string | null
          handled_by?: string | null
          id?: number
          reason: string
          reporter_id?: string | null
          status?: string
          target_id: string
          target_type: string
        }
        Update: {
          created_at?: string
          handle_note?: string | null
          handled_at?: string | null
          handled_by?: string | null
          id?: never
          reason?: string
          reporter_id?: string | null
          status?: string
          target_id?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "reports_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      segment_send_logs: {
        Row: {
          channel: string | null
          created_at: string
          id: number
          recipient_count: number
          segment_id: string | null
          sent_by: string | null
        }
        ComputedFields: never
        Insert: {
          channel?: string | null
          created_at?: string
          id?: never
          recipient_count: number
          segment_id?: string | null
          sent_by?: string | null
        }
        Update: {
          channel?: string | null
          created_at?: string
          id?: never
          recipient_count?: number
          segment_id?: string | null
          sent_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "segment_send_logs_segment_id_fkey"
            columns: ["segment_id"]
            isOneToOne: false
            referencedRelation: "member_segments"
            referencedColumns: ["id"]
          },
        ]
      }
      sensitive_words: {
        Row: {
          created_at: string
          created_by: string | null
          enabled: boolean
          id: number
          level: string
          word: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          id?: never
          level: string
          word: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          enabled?: boolean
          id?: never
          level?: string
          word?: string
        }
        Relationships: []
      }
      site_settings: {
        Row: {
          key: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value?: string
        }
        Update: {
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      song_audio_uploads: {
        Row: {
          created_at: string
          path: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          path: string
          profile_id: string
        }
        Update: {
          created_at?: string
          path?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "song_audio_uploads_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      song_posts: {
        Row: {
          audio_path: string
          author_id: string
          created_at: string
          description: string | null
          duration_seconds: number | null
          id: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audio_path: string
          author_id: string
          created_at?: string
          description?: string | null
          duration_seconds?: number | null
          id?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          audio_path?: string
          author_id?: string
          created_at?: string
          description?: string | null
          duration_seconds?: number | null
          id?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      time_capsules: {
        Row: {
          author_id: string | null
          content: string
          created_at: string
          deleted_at: string | null
          hidden_at: string | null
          hidden_by: string | null
          hidden_reason: string | null
          id: number
          is_public: boolean
          open_at: string
          title: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          content: string
          created_at?: string
          deleted_at?: string | null
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: number
          is_public?: boolean
          open_at: string
          title: string
        }
        Update: {
          author_id?: string | null
          content?: string
          created_at?: string
          deleted_at?: string | null
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: never
          is_public?: boolean
          open_at?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_capsules_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      timelines: {
        Row: {
          content: string | null
          created_at: string
          deleted_at: string | null
          happened_on: string
          hidden_at: string | null
          hidden_by: string | null
          hidden_reason: string | null
          id: number
          media_url: string | null
          profile_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          created_at?: string
          deleted_at?: string | null
          happened_on: string
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: number
          media_url?: string | null
          profile_id: string
          title: string
        }
        Update: {
          content?: string | null
          created_at?: string
          deleted_at?: string | null
          happened_on?: string
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: never
          media_url?: string | null
          profile_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "timelines_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wishes: {
        Row: {
          author_id: string | null
          content: string
          created_at: string
          deleted_at: string | null
          hidden_at: string | null
          hidden_by: string | null
          hidden_reason: string | null
          id: number
          likes: number
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          content: string
          created_at?: string
          deleted_at?: string | null
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: number
          likes?: number
        }
        Update: {
          author_id?: string | null
          content?: string
          created_at?: string
          deleted_at?: string | null
          hidden_at?: string | null
          hidden_by?: string | null
          hidden_reason?: string | null
          id?: never
          likes?: number
        }
        Relationships: [
          {
            foreignKeyName: "wishes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      zhi_work_orders: {
        Row: {
          admin_reply: string | null
          code_verified: boolean
          confirmed_at: string | null
          confirmed_by: string | null
          content: string
          created_at: string
          created_by: string | null
          handled_at: string | null
          id: number
          source: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_reply?: string | null
          code_verified?: boolean
          confirmed_at?: string | null
          confirmed_by?: string | null
          content: string
          created_at?: string
          created_by?: string | null
          handled_at?: string | null
          id?: never
          source?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          admin_reply?: string | null
          code_verified?: boolean
          confirmed_at?: string | null
          confirmed_by?: string | null
          content?: string
          created_at?: string
          created_by?: string | null
          handled_at?: string | null
          id?: never
          source?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _segment_matched_members: {
        Args: { p_rules: Json }
        Returns: {
          created_at: string
          display_name: string
          id: string
          username: string
        }[]
      }
      _validate_segment_rules: { Args: { p_rules: Json }; Returns: undefined }
      add_group_members: {
        Args: { p_conversation_id: number; p_member_ids: string[] }
        Returns: number
      }
      admin_analytics_overview: { Args: { p_days?: number }; Returns: Json }
      admin_app_click_stats: { Args: { p_days?: number }; Returns: Json }
      admin_appeal_target: {
        Args: { p_target_id: string; p_target_type: string }
        Returns: Json
      }
      admin_apply_member_moderation: {
        Args: {
          p_action_type: string
          p_duration_hours?: number
          p_reason: string
          p_target_user_id: string
        }
        Returns: string
      }
      admin_backup_latest: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_backup_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_change_own_username: {
        Args: { p_current_pin: string; p_new_username: string }
        Returns: string
      }
      admin_change_secondary_password: {
        Args: { p_current_pin: string; p_new_pin: string }
        Returns: boolean
      }
      admin_check_report_threshold: {
        Args: { p_multiplier?: number; p_reference_date?: string }
        Returns: Json
      }
      admin_client_platform_members: {
        Args: Record<PropertyKey, never>
        Returns: {
          app_version_code: number
          app_version_name: string
          client_platform: string
          device: string
          display_name: string
          id: string
          presence_updated_at: string
          username: string
        }[]
      }
      admin_client_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_confirm_authorized_request: {
        Args: {
          p_confirm: boolean
          p_note?: string | null
          p_request_id: string
        }
        Returns: Json
      }
      admin_create_app_announcement: {
        Args: {
          p_action_label?: string
          p_action_url?: string
          p_body: string
          p_expires_at?: string
          p_image_url?: string
          p_show_popup?: boolean
          p_starts_at?: string
          p_title: string
          p_visual_style?: string
        }
        Returns: Json
      }
      admin_create_approval_flow: {
        Args: {
          p_edges: Json
          p_flow_type: string
          p_name: string
          p_nodes: Json
        }
        Returns: string
      }
      admin_create_maintenance_code: {
        Args: { p_max_uses?: number; p_valid_minutes?: number }
        Returns: { code: string; expires_at: string; max_uses: number }
      }
      admin_create_member_segment: {
        Args: { p_name: string; p_rules: Json }
        Returns: string
      }
      admin_create_report_subscription: {
        Args: {
          p_report_type: string
          p_send_day?: number
          p_send_time?: string
          p_send_weekday?: number
          p_subscriber_email: string
          p_threshold_enabled?: boolean
          p_threshold_multiplier?: number
        }
        Returns: Json
      }
      admin_create_room: {
        Args: {
          p_group_name: string
          p_member_ids?: string[]
          p_visibility?: string
        }
        Returns: number
      }
      admin_decide_appeal: {
        Args: { p_approve: boolean; p_id: number; p_reply?: string }
        Returns: Json
      }
      admin_decide_sensitive_action: {
        Args: { p_approve: boolean; p_note?: string; p_request_id: string }
        Returns: undefined
      }
      admin_delete_approval_flow: {
        Args: { p_flow_id: string }
        Returns: undefined
      }
      admin_delete_member_account: {
        Args: { target: string }
        Returns: undefined
      }
      admin_delete_member_segment: {
        Args: { p_segment_id: string }
        Returns: boolean
      }
      admin_dissolve_room: {
        Args: { p_reason: string; p_room_id: number }
        Returns: undefined
      }
      admin_email_campaign_history: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_event_checkin: {
        Args: { p_checked: boolean; p_event_id: number; p_profile_id: string }
        Returns: Json
      }
      admin_event_signups: { Args: { p_event_id: number }; Returns: Json }
      admin_execute_sensitive_action: {
        Args: {
          p_action_type: string
          p_reason: string
          p_requested_role: string
          p_target_user_id: string
        }
        Returns: undefined
      }
      admin_export_time_capsules: {
        Args: Record<PropertyKey, never>
        Returns: {
          author_id: string
          content: string
          created_at: string
          deleted_at: string
          id: number
          is_public: boolean
          open_at: string
          title: string
        }[]
      }
      admin_generate_report: {
        Args: {
          p_reference_date?: string
          p_report_type: string
          p_threshold_multiplier?: number
        }
        Returns: Json
      }
      admin_get_flow_current_node: {
        Args: { p_request_id: string }
        Returns: Json
      }
      admin_get_guest_access_settings: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_handle_login_anomaly: {
        Args: { p_event_id: number; p_status: string }
        Returns: Json
      }
      admin_list_admin_app_releases: {
        Args: Record<PropertyKey, never>
        Returns: {
          apk_url: string
          force_update: boolean
          id: number
          min_code: number
          published_at: string
          update_notes: string
          version_code: number
          version_name: string
        }[]
      }
      admin_list_anonymous_questions: {
        Args: Record<PropertyKey, never>
        Returns: {
          answer: string
          asker_id: string
          asker_name: string
          created_at: string
          id: string
          is_public: boolean
          moderation_hidden: boolean
          question: string
          recipient_id: string
          recipient_name: string
          status: string
        }[]
      }
      admin_list_app_announcements: {
        Args: Record<PropertyKey, never>
        Returns: {
          action_label: string
          action_url: string
          body: string
          created_at: string
          expires_at: string
          id: number
          image_url: string
          is_published: boolean
          published_at: string
          show_popup: boolean
          starts_at: string
          title: string
          visual_style: string
        }[]
      }
      admin_list_app_click_events: {
        Args: { p_app?: string; p_days?: number; p_limit?: number }
        Returns: {
          app: string
          app_version_code: number
          app_version_name: string
          client_platform: string
          created_at: string
          device_label: string
          display_name: string
          event: string
          id: number
          profile_id: string
          source: string
        }[]
      }
      admin_list_app_releases: {
        Args: Record<PropertyKey, never>
        Returns: {
          apk_url: string
          force_update: boolean
          id: number
          min_code: number
          published_at: string
          update_notes: string
          version_code: number
          version_name: string
        }[]
      }
      admin_list_approval_flow_types: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_list_approval_flows: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_list_login_anomalies: {
        Args: { p_limit?: number; p_offset?: number; p_status?: string }
        Returns: Json
      }
      admin_list_maintenance_send_logs: {
        Args: { p_limit?: number }
        Returns: Json
      }
      admin_list_maintenance_subscribers: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_status?: string
        }
        Returns: Json
      }
      admin_list_member_devices: {
        Args: { p_current_ua_hash?: string; p_target: string }
        Returns: Json
      }
      admin_list_member_segments: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          created_by: string
          id: string
          is_enabled: boolean
          is_preset: boolean
          member_count: number
          name: string
          rules: Json
          updated_at: string
        }[]
      }
      admin_list_musicdl_app_releases: {
        Args: Record<PropertyKey, never>
        Returns: {
          apk_url: string
          force_update: boolean
          id: number
          min_code: number
          published_at: string
          update_notes: string
          version_code: number
          version_name: string
        }[]
      }
      admin_list_native_app_releases: {
        Args: Record<PropertyKey, never>
        Returns: {
          apk_sha256: string
          apk_url: string
          file_size_bytes: number
          force_update: boolean
          id: number
          min_code: number
          published_at: string
          update_notes: string
          version_code: number
          version_name: string
        }[]
      }
      admin_list_notifications: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: {
          body: string
          created_at: string
          id: number
          is_read: boolean
          link: string
          profile_id: string
          title: string
          type: string
        }[]
      }
      admin_list_own_sessions: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          device_label: string
          is_current: boolean
          not_after: string
          refreshed_at: string
          session_id: string
          updated_at: string
        }[]
      }
      admin_list_record_versions: {
        Args: {
          p_actor?: string
          p_from?: string
          p_limit?: number
          p_offset?: number
          p_target_table?: string
          p_to?: string
        }
        Returns: Json
      }
      admin_list_recruit_applications: {
        Args: { p_limit?: number; p_position_id?: number; p_status?: string }
        Returns: {
          admin_note: string
          created_at: string
          email_sent_at: string
          email_status: string
          experience: string
          id: number
          interview_at: string
          interview_note: string
          intro: string
          name: string
          phone: string
          position_id: number
          position_title: string
          qq_email: string
          reviewed_at: string
          status: string
        }[]
      }
      admin_list_recruit_position_requests: {
        Args: { p_status?: string }
        Returns: {
          admin_note: string
          created_at: string
          created_position_id: number
          department: string
          description: string
          id: number
          qq_email: string
          reviewed_at: string
          salary_max: number
          salary_min: number
          status: string
          title: string
        }[]
      }
      admin_list_recruit_positions: {
        Args: Record<PropertyKey, never>
        Returns: {
          approved_count: number
          created_at: string
          department: string
          description: string
          holder_names: string[]
          id: number
          is_open: boolean
          pending_count: number
          quota: number
          requirements: string
          salary_max: number
          salary_min: number
          sort_order: number
          title: string
          total_count: number
        }[]
      }
      admin_list_report_send_logs: { Args: { p_limit?: number }; Returns: Json }
      admin_list_report_subscriptions: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_list_room_messages: {
        Args: {
          p_before_id?: number
          p_limit?: number
          p_room_id: number
          p_sender_id?: string
        }
        Returns: Json
      }
      admin_list_rooms: {
        Args: {
          p_include_dissolved?: boolean
          p_limit?: number
          p_offset?: number
        }
        Returns: Json
      }
      admin_list_time_capsules_meta: {
        Args: Record<PropertyKey, never>
        Returns: {
          author_id: string
          created_at: string
          deleted_at: string
          hidden_at: string
          hidden_reason: string
          id: number
          is_public: boolean
          open_at: string
          title: string
        }[]
      }
      admin_login_is_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      admin_login_password_status: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      admin_member_accounts: {
        Args: Record<PropertyKey, never>
        Returns: {
          app_version_code: number
          app_version_name: string
          client: string
          client_platform: string
          created_at: string
          device: string
          display_name: string
          email: string
          id: string
          joined: boolean
          last_sign_in_at: string
          location: string
          presence_updated_at: string
          real_name: string
          role: string
          username: string
        }[]
      }
      admin_member_activity: { Args: { p_target: string }; Returns: Json }
      admin_member_moderation: {
        Args: { p_target_user_id: string }
        Returns: Json
      }
      admin_member_risk_list: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_member_stats: { Args: { p_user_id: string }; Returns: Json }
      admin_moderate_content: {
        Args: {
          p_action: string
          p_id: string
          p_kind: string
          p_reason?: string
        }
        Returns: Json
      }
      admin_netease_status: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_onboarding_lists: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_own_account: {
        Args: Record<PropertyKey, never>
        Returns: {
          display_name: string
          email: string
          role: string
          username: string
        }[]
      }
      admin_patrol_latest: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_presence_summary: {
        Args: Record<PropertyKey, never>
        Returns: { online_count: number; active_count: number; sampled_at: string }
      }
      admin_publish_admin_app_release: {
        Args: {
          p_apk_url: string
          p_force_update?: boolean
          p_min_code?: number
          p_notes?: string
          p_version_code: number
          p_version_name: string
        }
        Returns: number
      }
      admin_publish_app_release: {
        Args: {
          p_apk_url: string
          p_force_update?: boolean
          p_min_code?: number
          p_notes?: string
          p_version_code: number
          p_version_name: string
        }
        Returns: number
      }
      admin_publish_musicdl_app_release: {
        Args: {
          p_apk_url: string
          p_force_update?: boolean
          p_min_code?: number
          p_notes?: string
          p_version_code: number
          p_version_name: string
        }
        Returns: number
      }
      admin_publish_native_app_release: {
        Args: {
          p_apk_sha256: string
          p_apk_url: string
          p_file_size_bytes: number
          p_force_update: boolean
          p_min_code: number
          p_update_notes: string
          p_version_code: number
          p_version_name: string
        }
        Returns: number
      }
      admin_purge_board_message: {
        Args: { p_id: number }
        Returns: boolean
      }
      admin_purge_comment: {
        Args: { p_id: number }
        Returns: boolean
      }
      admin_purge_post: {
        Args: { p_id: number }
        Returns: boolean
      }
      admin_recent_moderation_ops: { Args: { p_limit?: number }; Returns: Json }
      admin_record_manual_backup: {
        Args: { p_note: string; p_scope: string }
        Returns: number
      }
      admin_record_nudge: {
        Args: { p_kind: string; p_profile_id: string }
        Returns: number
      }
      admin_recruit_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_request_sensitive_action: {
        Args: {
          p_action_type: string
          p_reason: string
          p_requested_role: string
          p_target_user_id: string
        }
        Returns: string
      }
      admin_resolve_authorized_request: {
        Args: { p_found: boolean; p_note?: string | null; p_request_id: string }
        Returns: Json
      }
      admin_resolve_login_identity: {
        Args: { p_ident: string }
        Returns: {
          email: string
          user_id: string
        }[]
      }
      admin_resolve_segment_email_recipients: {
        Args: { p_segment_id: string }
        Returns: Json
      }
      admin_resource_usage: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_restore_room: {
        Args: { p_room_id: number }
        Returns: undefined
      }
      admin_retry_report_send: { Args: { p_log_id: string }; Returns: Json }
      admin_review_recruit_application: {
        Args: {
          p_id: number
          p_interview_at?: string
          p_interview_note?: string
          p_note?: string
          p_status: string
        }
        Returns: {
          id: number
          name: string
          position_id: number
          position_title: string
          qq_email: string
          status: string
        }[]
      }
      admin_review_recruit_applications_batch: {
        Args: { p_ids: number[]; p_note?: string; p_status: string }
        Returns: Json
      }
      admin_review_recruit_position_request: {
        Args: { p_id: number; p_note?: string; p_status: string }
        Returns: {
          created_position_id: number
          id: number
          status: string
          title: string
        }[]
      }
      admin_revoke_maintenance_codes: {
        Args: Record<PropertyKey, never>
        Returns: { ok: boolean; revoked_count: number }
      }
      admin_revoke_member_moderation: {
        Args: { p_action_id: string; p_reason: string }
        Returns: undefined
      }
      admin_revoke_other_admin_sessions: {
        Args: { p_keep_session_id: string; p_user_id: string }
        Returns: undefined
      }
      admin_rollback_native_app_release: {
        Args: { p_release_id: number }
        Returns: number
      }
      admin_room_add_member: {
        Args: { p_member_ids: string[]; p_room_id: number }
        Returns: number
      }
      admin_room_mute_member: {
        Args: {
          p_duration_hours?: number
          p_reason: string
          p_room_id: number
          p_target_profile_id: string
        }
        Returns: string
      }
      admin_room_remove_member: {
        Args: { p_room_id: number; p_target_profile_id: string }
        Returns: undefined
      }
      admin_room_unmute_member: {
        Args: { p_reason: string; p_room_id: number; p_target_profile_id: string }
        Returns: undefined
      }
      admin_save_guest_access_setting: {
        Args: { p_key: string; p_value: string }
        Returns: undefined
      }
      admin_secondary_password_status: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      admin_security_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_send_member_message: {
        Args: {
          p_body: string
          p_link?: string
          p_recipient_ids: string[]
          p_title: string
        }
        Returns: number
      }
      admin_send_notification_campaign: {
        Args: {
          p_body: string
          p_link?: string
          p_recipient_ids?: string[]
          p_title: string
        }
        Returns: number
      }
      admin_send_notification_to_segment: {
        Args: {
          p_body: string
          p_link?: string
          p_segment_id: string
          p_title: string
        }
        Returns: number
      }
      admin_sensitive_action_requests: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_set_anonymous_question_hidden: {
        Args: { p_hidden: boolean; p_question_id: string }
        Returns: boolean
      }
      admin_set_app_announcement_status: {
        Args: { p_announcement_id: number; p_is_published: boolean }
        Returns: undefined
      }
      admin_set_approval_flow_enabled: {
        Args: { p_enabled: boolean; p_flow_id: string }
        Returns: undefined
      }
      admin_set_comment_hidden: {
        Args: { p_hidden: boolean; p_id: number }
        Returns: undefined
      }
      admin_set_notification_read: {
        Args: { p_id: number }
        Returns: boolean
      }
      admin_set_post_hidden: {
        Args: { p_hidden: boolean; p_id: number }
        Returns: undefined
      }
      admin_set_post_pin: {
        Args: { p_featured: boolean; p_id: number; p_pinned: boolean }
        Returns: Json
      }
      admin_set_recruit_close_at: {
        Args: { p_close_at: string }
        Returns: string
      }
      admin_set_recruit_interview: {
        Args: {
          p_id: number
          p_interview_at: string
          p_interview_note?: string
        }
        Returns: {
          id: number
          interview_at: string
          interview_note: string
        }[]
      }
      admin_set_report_subscription_enabled: {
        Args: { p_enabled: boolean; p_subscription_id: string }
        Returns: Json
      }
      admin_set_room_visibility: {
        Args: { p_room_id: number; p_visibility: string }
        Returns: undefined
      }
      admin_set_secondary_password: {
        Args: { p_pin: string }
        Returns: boolean
      }
      admin_todo_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_undo_moderation: { Args: { p_audit_id: number }; Returns: Json }
      admin_update_approval_flow: {
        Args: {
          p_edges: Json
          p_flow_id: string
          p_flow_type: string
          p_name: string
          p_nodes: Json
        }
        Returns: undefined
      }
      admin_update_feedback: {
        Args: { p_admin_note?: string; p_feedback_id: number; p_status: string }
        Returns: undefined
      }
      admin_update_member_segment: {
        Args: {
          p_is_enabled: boolean
          p_name: string
          p_rules: Json
          p_segment_id: string
        }
        Returns: boolean
      }
      admin_update_profile: {
        Args: { target: string; p_display_name?: string | null; p_real_name?: string | null; p_signature?: string | null; p_bio?: string | null; p_personality?: string | null; p_hobbies?: string | null; p_age?: number | null; p_video_status?: string | null }
        Returns: undefined
      }
      admin_update_report_subscription: {
        Args: {
          p_is_enabled?: boolean
          p_report_type?: string
          p_send_day?: number
          p_send_time?: string
          p_send_weekday?: number
          p_subscriber_email?: string
          p_subscription_id: string
          p_threshold_enabled?: boolean
          p_threshold_multiplier?: number
        }
        Returns: Json
      }
      admin_upsert_login_password: {
        Args: { p_password: string; p_user_id: string }
        Returns: boolean
      }
      admin_upsert_recruit_position: {
        Args: {
          p_department: string
          p_description: string
          p_holder_names?: string[]
          p_id: number
          p_is_open: boolean
          p_quota: number
          p_requirements: string
          p_salary_max: number
          p_salary_min: number
          p_sort_order: number
          p_title: string
        }
        Returns: number
      }
      admin_verify_login_password: {
        Args: { p_password: string; p_user_id: string }
        Returns: string
      }
      admin_verify_secondary_password: {
        Args: { p_pin: string }
        Returns: boolean
      }
      anonymous_question_profile: {
        Args: { p_profile_id: string }
        Returns: {
          display_name: string
          id: string
          username: string
        }[]
      }
      answer_anonymous_question: {
        Args: { p_answer: string; p_publish?: boolean; p_question_id: string }
        Returns: boolean
      }
      app_auth_exchange: {
        Args: {
          p_client_id: string
          p_code_hash: string
          p_code_verifier: string
          p_redirect_uri: string
        }
        Returns: {
          enc_refresh_iv: string
          enc_refresh_token: string
          user_id: string
        }[]
      }
      app_auth_issue: {
        Args: {
          p_client_id: string
          p_code_challenge: string
          p_code_hash: string
          p_enc_refresh_iv: string
          p_enc_refresh_token: string
          p_expires_at: string
          p_redirect_uri: string
          p_scope: string
          p_state: string
          p_user_id: string
        }
        Returns: undefined
      }
      appeal_validate_target: {
        Args: {
          p_profile_id: string
          p_target_id: string
          p_target_type: string
        }
        Returns: undefined
      }
      award_points: {
        Args: {
          p_points: number
          p_profile_id: string
          p_ref_id?: number
          p_ref_type?: string
        }
        Returns: Json
      }
      begin_trusted_username_login_attempt: {
        Args: { p_token_hash: string; p_username: string }
        Returns: Json
      }
      begin_username_login_attempt: {
        Args: { p_username_hash: string }
        Returns: Json
      }
      block_member: { Args: { target: string }; Returns: undefined }
      bootstrap_super_admin: { Args: { uname: string }; Returns: undefined }
      bump_hot_snippet_view: { Args: { p_id: number }; Returns: undefined }
      bump_page_view: { Args: { p_key: string }; Returns: number }
      cast_post_impression_vote: {
        Args: { p_option_id: number; p_post_id: number }
        Returns: boolean
      }
      check_file_references: {
        Args: { p_bucket: string; p_path: string }
        Returns: Json
      }
      claim_location_geocode_slot: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      cleanup_expired_messages: {
        Args: { p_conversation_id?: number }
        Returns: number
      }
      clear_game_profile: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      clear_username_login_attempts: {
        Args: { p_identifier_hash: string }
        Returns: undefined
      }
      confirm_zhi_work_order: {
        Args: { p_order_id: number }
        Returns: undefined
      }
      consume_dev_feedback_attempt: {
        Args: { p_profile_id: string }
        Returns: boolean
      }
      consume_username_login_attempt: {
        Args: { p_identifier_hash: string; p_ip_hash: string }
        Returns: boolean
      }
      consume_username_login_recovery: {
        Args: { p_ip_hash: string; p_username_hash: string }
        Returns: boolean
      }
      consume_username_login_recovery_recipient: {
        Args: { p_email_hash: string }
        Returns: boolean
      }
      count_account_posts: { Args: { p_target: string }; Returns: Json }
      couple_quiz_admin_list: { Args: { p_limit?: number }; Returns: Json }
      couple_quiz_submit: {
        Args: {
          p_answers: Json
          p_current_index: number
          p_finished_at: string
          p_from: string
          p_id: string
          p_started_at: string
          p_status: string
          p_to: string
          p_total_seconds: number
        }
        Returns: undefined
      }
      create_group_conversation: {
        Args: {
          p_group_name: string
          p_member_ids: string[]
          p_visibility?: string
        }
        Returns: number
      }
      create_invite_code: {
        Args: { new_code: string; nick: string | null }
        Returns: string
      }
      create_post_impression_poll: {
        Args: { p_options: string[]; p_post_id: number; p_question: string }
        Returns: boolean
      }
      create_song_audio_upload: { Args: { p_ext: string }; Returns: string }
      create_zhi_work_order: {
        Args: { p_content: string; p_title: string }
        Returns: number
      }
      delete_account_posts: { Args: { p_target: string }; Returns: Json }
      delete_anonymous_question: {
        Args: { p_question_id: string }
        Returns: boolean
      }
      delete_chat_message: {
        Args: { p_message_id: number }
        Returns: undefined
      }
      delete_chat_message_for_me: {
        Args: { p_message_id: number }
        Returns: undefined
      }
      delete_invite_code: { Args: { cid: number }; Returns: undefined }
      delete_member: { Args: { target: string }; Returns: undefined }
      delete_storage_files: {
        Args: { p_bucket: string; p_paths: string[] }
        Returns: Json
      }
      edit_chat_message: {
        Args: { p_body: string; p_message_id: number }
        Returns: undefined
      }
      find_duplicate_files: { Args: { p_bucket?: string }; Returns: Json }
      finish_username_login_attempt: {
        Args: { p_success: boolean; p_token: string; p_username_hash: string }
        Returns: boolean
      }
      forward_chat_message: {
        Args: {
          p_forwarded_media_body?: string
          p_source_message_id: number
          p_target_conversation_id: number
        }
        Returns: number
      }
      friend_requests: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar_path: string
          created_at: string
          display_name: string
          id: string
          username: string
        }[]
      }
      game_badges: {
        Args: { p_as_visitor?: boolean }
        Returns: {
          game_name: string
          game_uid: string
          profile_id: string
          rank: string
        }[]
      }
      get_excel_import_spec: { Args: { p_kind: string }; Returns: Json }
      get_group_conversation_details: {
        Args: { p_conversation_id: number }
        Returns: {
          conversation_id: number
          created_by: string
          dissolved_at: string | null
          group_avatar_path: string
          group_name: string
          member_count: number
          members: Json
          my_role: string
          visibility: string
        }[]
      }
      get_member_badges: { Args: { p_profile_id: string }; Returns: Json }
      get_member_credit: {
        Args: { p_profile_id: string }
        Returns: Json
      }
      get_my_credit: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_my_growth_summary: {
        Args: Record<PropertyKey, never>
        Returns: {
          active_days: number
          comments: number
          events: number
          first_event_at: string
          first_photo_at: string
          first_post_at: string
          notices: number
          photos: number
          posts: number
          seventh_active_day: string
          tenth_comment_at: string
        }[]
      }
      get_my_ledger: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: Json
      }
      get_my_notification_preferences: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_my_shared_region: {
        Args: Record<PropertyKey, never>
        Returns: {
          location: string
          location_consented_at: string
          location_share_enabled: boolean
        }[]
      }
      get_or_create_conversation: { Args: { other: string }; Returns: number }
      get_page_views: { Args: { p_key: string }; Returns: number }
      get_points_leaderboard: { Args: { p_limit?: number }; Returns: Json }
      get_post_impression_poll_results: {
        Args: { p_post_ids: number[] }
        Returns: {
          my_option_id: number
          option_id: number
          option_label: string
          option_position: number
          post_id: number
          question: string
          total_votes: number
          vote_count: number
        }[]
      }
      get_room_message_reads: {
        Args: { p_message_id: number }
        Returns: {
          display_name: string | null
          profile_id: string
          read_at: string
          username: string
        }[]
      }
      get_storage_usage: { Args: Record<PropertyKey, never>; Returns: Json }
      guest_public_posts: {
        Args: { p_limit?: number; p_offset?: number; p_section?: string }
        Returns: {
          author_name: string
          comment_count: number
          content: string
          created_at: string
          id: number
          image_url: string
          like_count: number
          section: string
        }[]
      }
      hide_conversation: {
        Args: { p_conversation_id: number }
        Returns: undefined
      }
      import_event_registrations: {
        Args: {
          p_dry_run?: boolean
          p_event_id: number
          p_rows: Json
          p_source_name?: string
        }
        Returns: Json
      }
      import_recruit_applications: {
        Args: { p_dry_run?: boolean; p_rows: Json; p_source_name?: string }
        Returns: Json
      }
      internal_event_reg_upsert: {
        Args: { p_event_id: number; p_profile_id: string }
        Returns: undefined
      }
      internal_excel_assert_admin: {
        Args: { p_kind: string }
        Returns: undefined
      }
      internal_excel_validate_rows: {
        Args: { p_event_id: number; p_kind: string; p_rows: Json }
        Returns: Json
      }
      internal_moderate_apply: {
        Args: {
          p_action: string
          p_extra_detail?: Json
          p_id: string
          p_kind: string
          p_reason?: string
        }
        Returns: Json
      }
      internal_storage_assert_bucket: {
        Args: { p_bucket: string }
        Returns: undefined
      }
      internal_storage_base_name: { Args: { p_path: string }; Returns: string }
      internal_storage_find_references: {
        Args: { p_bucket: string; p_path: string }
        Returns: Json[]
      }
      internal_storage_is_referenced: {
        Args: { p_bucket: string; p_path: string }
        Returns: boolean
      }
      internal_storage_normalize_path: {
        Args: { p_bucket: string; p_value: string }
        Returns: string
      }
      invite_nickname: { Args: Record<PropertyKey, never>; Returns: string }
      is_member: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_room_muted: {
        Args: { p_room_id: number }
        Returns: boolean
      }
      is_username_login_device: {
        Args: { p_token_hash: string; p_username: string }
        Returns: boolean
      }
      join_class: { Args: { code: string }; Returns: boolean }
      join_with_code: { Args: { code: string }; Returns: string }
      join_public_room: {
        Args: { p_room_id: number }
        Returns: undefined
      }
      leave_group_conversation: {
        Args: { p_conversation_id: number }
        Returns: undefined
      }
      link_love_wall_media_post: {
        Args: { p_path: string; p_post_id: string }
        Returns: undefined
      }
      list_badges: { Args: Record<PropertyKey, never>; Returns: Json }
      list_events_with_signups: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      list_orphan_files: {
        Args: { p_bucket: string; p_limit?: number; p_offset?: number }
        Returns: Json
      }
      list_public_rooms: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          group_name: string
          last_message_at: string | null
          member_count: number
          room_id: number
        }[]
      }
      list_storage_files: {
        Args: {
          p_bucket: string
          p_limit?: number
          p_offset?: number
          p_prefix?: string
        }
        Returns: Json
      }
      list_time_capsules: {
        Args: { p_trash?: boolean }
        Returns: {
          author_id: string
          created_at: string
          deleted_at: string
          hidden_at: string
          hidden_reason: string
          id: number
          is_public: boolean
          open_at: string
          title: string
        }[]
      }
      log_admin_action: {
        Args: { p_action: string; p_detail?: string }
        Returns: undefined
      }
      log_admin_action_id: {
        Args: { p_action: string; p_detail?: string }
        Returns: number
      }
      log_app_click: {
        Args: {
          p_app: string
          p_app_version_code?: number
          p_app_version_name?: string
          p_client_platform?: string
          p_device_label?: string
          p_event: string
          p_source?: string
          p_user_agent?: string
        }
        Returns: number
      }
      log_music_download: {
        Args: {
          p_artist: string
          p_device_label: string
          p_error: string
          p_file_size: number
          p_site_user_id?: string
          p_site_username?: string
          p_song_id: string
          p_song_name: string
          p_status: string
        }
        Returns: number
      }
      love_wall_guest_published: {
        Args: Record<PropertyKey, never>
        Returns: {
          category: string
          comment_count: number
          content: string
          created_at: string
          id: string
          is_anonymous: boolean
          recipient_name: string
        }[]
      }
      love_wall_media_for_posts: {
        Args: { p_post_ids: string[] }
        Returns: {
          id: string
          kind: string
          path: string
          post_id: string
          sort: number
        }[]
      }
      love_wall_media_paths_referenced: {
        Args: { p_paths: string[] }
        Returns: {
          path: string
        }[]
      }
      love_wall_post_published: {
        Args: { p_post_id: string }
        Returns: boolean
      }
      love_wall_published: {
        Args: Record<PropertyKey, never>
        Returns: {
          author_display_name: string
          category: string
          content: string
          created_at: string
          id: string
          is_anonymous: boolean
          recipient_name: string
          status: string
        }[]
      }
      maintenance_redeem_code: {
        Args: { p_code: string }
        Returns: { ok: boolean; message?: string; token?: string; expires_at?: string }
      }
      maintenance_validate_access: {
        Args: { p_token: string }
        Returns: boolean
      }
      mark_app_announcement_read: {
        Args: { p_announcement_id: number }
        Returns: undefined
      }
      mark_conversation_read: {
        Args: { p_conversation_id: number; p_send_receipt?: boolean }
        Returns: number
      }
      mark_room_message_read: {
        Args: { p_message_id: number }
        Returns: number
      }
      match_member_segment: { Args: { p_rules: Json }; Returns: Json }
      match_member_segment_by_id: {
        Args: { p_segment_id: string }
        Returns: Json
      }
      member_active_broadcasts: {
        Args: { p_client_platform: string }
        Returns: {
          action_label: string
          action_url: string
          audience: string
          body: string
          button_label: string
          created_at: string
          delivery_last_viewed_at: string
          delivery_view_count: number
          expires_at: string
          id: number
          image_url: string
          is_forced: boolean
          kind: string
          max_impressions: number
          options: Json
          poke_at: string
          poke_count: number
          poke_target_matches: boolean
          release_apk_url: string
          release_notes: string
          release_version_code: number
          release_version_name: string
          repeat_interval_hours: number
          starts_at: string
          title: string
          visual_style: string
        }[]
      }
      list_my_trash_items: { Args: Record<PropertyKey, never>; Returns: Json }
      member_community_stats: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      member_create_appeal: {
        Args: { p_reason: string; p_target_id: string; p_target_type: string }
        Returns: Json
      }
      member_credit_allows: {
        Args: { p_profile_id: string; p_scope: string }
        Returns: boolean
      }
      member_detail: {
        Args: { p_as_visitor?: boolean; uid: string }
        Returns: { id: string; username: string; display_name: string | null; age: number | null; personality: string | null; signature: string | null; bio: string | null; hobbies: string | null; avatar_path: string | null; theme: Json; contact: string | null; social: string | null }[]
      }
      member_directory: {
        Args: { lim?: number; q?: string; skip?: number }
        Returns: { id: string; username: string; display_name: string | null; personality: string | null; signature: string | null; avatar_path: string | null }[]
      }
      member_event_cancel: { Args: { p_event_id: number }; Returns: Json }
      member_event_signup: { Args: { p_event_id: number }; Returns: Json }
      member_export_my_data: { Args: Record<PropertyKey, never>; Returns: Json }
      member_moderation_allows: { Args: { p_scope: string }; Returns: boolean }
      member_my_deletion_request: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      member_my_discipline: { Args: Record<PropertyKey, never>; Returns: Json }
      member_request_account_deletion: {
        Args: { p_reason: string }
        Returns: Json
      }
      member_video: {
        Args: { uid: string }
        Returns: { path: string; status: string }[]
      }
      migrate_legacy_love_wall_media_path: {
        Args: { p_media_id: string; p_new_path: string; p_old_path: string }
        Returns: undefined
      }
      moderation_check_text: {
        Args: { p_text: string }
        Returns: {
          level: string
          word: string
        }[]
      }
      moderation_normalize: { Args: { p_text: string }; Returns: string }
      moderation_precheck: {
        Args: { p_kind: string; p_text: string }
        Returns: Json
      }
      moderation_setting_bool: {
        Args: { p_default: boolean; p_key: string }
        Returns: boolean
      }
      moderation_setting_int: {
        Args: { p_default: number; p_key: string; p_max: number; p_min: number }
        Returns: number
      }
      my_account_status: { Args: Record<PropertyKey, never>; Returns: Json }
      my_anonymous_question_inbox: {
        Args: Record<PropertyKey, never>
        Returns: {
          answer: string
          answered_at: string
          created_at: string
          id: string
          is_public: boolean
          question: string
          status: string
        }[]
      }
      my_authorized_request_queue: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          id: string
          request_date: string
          request_type: string
          resolution_note: string | null
          status: string
        }[]
      }
      my_blocked_members: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar_path: string
          blocked_at: string
          display_name: string
          id: string
          username: string
        }[]
      }
      my_conversations: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar_path: string
          conversation_created_at: string
          conversation_id: number
          display_name: string
          last_message_at: string
          last_message_body: string
          last_message_deleted: boolean
          last_message_id: number
          last_message_sender_id: string
          muted: boolean
          other_last_read_message_id: number
          other_profile_id: string
          pinned_at: string | null
          unread_count: number
          username: string
        }[]
      }
      my_friends: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar_path: string
          display_name: string
          id: string
          username: string
        }[]
      }
      my_group_conversations: {
        Args: Record<PropertyKey, never>
        Returns: {
          conversation_created_at: string
          conversation_id: number
          dissolved_at: string | null
          group_avatar_path: string
          group_name: string
          last_message_at: string
          last_message_body: string
          last_message_deleted: boolean
          last_message_id: number
          last_message_sender_id: string
          member_count: number
          muted: boolean
          pinned_at: string | null
          unread_count: number
          visibility: string
        }[]
      }
      my_hidden_conversations: {
        Args: never
        Returns: {
          conversation_id: number
          is_group: boolean
          title: string | null
          avatar_path: string | null
          hidden_at: string
          last_message_body: string | null
          last_message_at: string | null
        }[]
      }
      my_review_estimates: { Args: Record<PropertyKey, never>; Returns: Json }
      my_role: {
        Args: Record<PropertyKey, never>
        Returns: string | null
      }
      my_sent_anonymous_questions: {
        Args: Record<PropertyKey, never>
        Returns: {
          answer: string
          answered_at: string
          created_at: string
          id: string
          question: string
          recipient_name: string
          status: string
        }[]
      }
      notify_post_author: {
        Args: {
          p_body: string
          p_link: string
          p_post_id: number
          p_title: string
        }
        Returns: number
      }
      profile_joined: { Args: { p_id: string }; Returns: boolean }
      public_admin_app_update: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      public_anonymous_question_answers: {
        Args: { p_profile_id: string }
        Returns: {
          answer: string
          answered_at: string
          id: string
          question: string
        }[]
      }
      public_app_announcements: {
        Args: Record<PropertyKey, never>
        Returns: {
          action_label: string
          action_url: string
          body: string
          created_at: string
          id: number
          image_url: string
          starts_at: string
          title: string
          visual_style: string
        }[]
      }
      public_app_downloads: { Args: Record<PropertyKey, never>; Returns: Json }
      public_app_update: { Args: Record<PropertyKey, never>; Returns: Json }
      public_confirm_maintenance_subscription: {
        Args: { p_token: string }
        Returns: Json
      }
      public_guest_landing: {
        Args: Record<PropertyKey, never>
        Returns: { site_title: string; site_subtitle: string; home_banner_text: string; home_banner_url: string; close_login_entry: string; skip_login_screen: string; maintenance: string; maintenance_title: string; maintenance_msg: string; notices: { id: number; title: string | null; content: string; created_at: string }[] }
      }
      public_musicdl_app_update: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      public_native_app_update: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      public_recruit_close_at: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      public_revoke_sessions_with_token: {
        Args: { p_token: string }
        Returns: Json
      }
      public_unsubscribe_maintenance: {
        Args: { p_token: string }
        Returns: Json
      }
      public_unsubscribe_report_subscription: {
        Args: { p_token: string }
        Returns: Json
      }
      read_time_capsule: {
        Args: { p_id: number }
        Returns: {
          author_id: string
          content: string
          created_at: string
          deleted_at: string
          id: number
          is_public: boolean
          open_at: string
          title: string
        }[]
      }
      reassign_file_reference: {
        Args: { p_bucket: string; p_new_path: string; p_old_path: string }
        Returns: Json
      }
      recall_room_message: {
        Args: { p_message_id: number; p_reason?: string }
        Returns: undefined
      }
      recheck_my_badges: { Args: Record<PropertyKey, never>; Returns: Json }
      record_auth_login_failure: {
        Args: { p_failure_class: string; p_method: string }
        Returns: undefined
      }
      record_broadcast_delivery_event: {
        Args: { p_broadcast_id: number; p_event: string }
        Returns: boolean
      }
      record_version_diff: {
        Args: { p_after: Json; p_before: Json }
        Returns: Json
      }
      record_version_insert: {
        Args: {
          p_actor: string
          p_after: Json
          p_before: Json
          p_operation: string
          p_target_id: string
          p_target_table: string
        }
        Returns: number
      }
      recruit_my_applications: {
        Args: { p_qq_email: string }
        Returns: {
          admin_note: string
          created_at: string
          id: number
          interview_at: string
          interview_note: string
          position_id: number
          position_title: string
          reviewed_at: string
          status: string
        }[]
      }
      recruit_position_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          occupied_count: number
          position_id: number
        }[]
      }
      register_love_wall_media_upload: {
        Args: { p_path: string }
        Returns: undefined
      }
      register_username_login_device: {
        Args: { p_token_hash: string; p_user_id: string }
        Returns: undefined
      }
      relationship_state: {
        Args: { target: string }
        Returns: {
          blocked_by_me: boolean
          blocked_me: boolean
          friend_requester: string
          friend_status: string
        }[]
      }
      remove_friend: { Args: { target: string }; Returns: undefined }
      remove_group_member: {
        Args: { p_conversation_id: number; p_target_profile_id: string }
        Returns: undefined
      }
      rename_group_conversation: {
        Args: { p_conversation_id: number; p_group_name: string }
        Returns: undefined
      }
      report_anonymous_question: {
        Args: { p_question_id: string; p_reason: string }
        Returns: boolean
      }
      report_internal_caller: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      report_resolve_subscriber: { Args: { p_email: string }; Returns: string }
      resolve_login_email: { Args: { ident: string }; Returns: string }
      respond_friend_request: {
        Args: { accept: boolean; req: string }
        Returns: undefined
      }
      restore_record_version: { Args: { p_version_id: number }; Returns: Json }
      restore_trash_item: { Args: { p_trash_id: number }; Returns: Json }
      review_game_profile: {
        Args: { approve: boolean; pid: string }
        Returns: undefined
      }
      revoke_all_sessions: {
        Args: { p_event_id?: number; p_target: string }
        Returns: Json
      }
      revoke_all_username_login_devices: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      revoke_my_shared_region: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      revoke_username_login_device: {
        Args: { p_token_hash: string }
        Returns: undefined
      }
      search_conversation_messages: {
        Args: { p_conversation_id: number; p_query: string; p_limit?: number }
        Returns: {
          message_id: number
          body: string
          sender_id: string
          created_at: string
        }[]
      }
      send_friend_request: { Args: { target: string }; Returns: string }
      send_room_message: {
        Args: { p_body: string; p_reply_to_id?: number; p_room_id: number }
        Returns: number
      }
      set_chat_background: {
        Args: { p_background: string; p_conversation_id: number }
        Returns: undefined
      }
      set_conversation_mute: {
        Args: { p_conversation_id: number; p_muted: boolean }
        Returns: undefined
      }
      set_conversation_pin: {
        Args: { p_conversation_id: number; p_pinned: boolean }
        Returns: undefined
      }
      set_disappearing_mode: {
        Args: { p_conversation_id: number; p_mode: string; p_seconds?: number }
        Returns: string
      }
      set_invite_code: { Args: { new_code: string }; Returns: undefined }
      set_invite_code_active: {
        Args: { active: boolean; cid: number }
        Returns: undefined
      }
      set_invite_settings: {
        Args: { new_code: string; nick: string }
        Returns: undefined
      }
      set_joined: { Args: { j: boolean; target: string }; Returns: undefined }
      set_my_profile_title: { Args: { p_title: string }; Returns: undefined }
      set_my_shared_region: { Args: { p_location: string }; Returns: string }
      set_role: {
        Args: { new_role: string; target: string }
        Returns: undefined
      }
      site_feature_enabled: { Args: { p_feature: string }; Returns: boolean }
      song_wall_published: {
        Args: Record<PropertyKey, never>
        Returns: {
          audio_path: string
          created_at: string
          description: string
          duration_seconds: number
          id: string
          title: string
        }[]
      }
      submit_anonymous_question: {
        Args: { p_content: string; p_recipient_id: string }
        Returns: string
      }
      submit_authorized_request: {
        Args: {
          p_confirmed?: boolean
          p_contact?: string
          p_description: string
          p_request_type: string
        }
        Returns: Json
      }
      submit_game_profile: {
        Args: { gname: string; guid: string | null; rnk: string | null }
        Returns: undefined
      }
      submit_intro_video: { Args: { p_path: string }; Returns: undefined }
      submit_maintenance_subscription: {
        Args: { p_email: string }
        Returns: Json
      }
      submit_recruit_application: {
        Args: {
          p_experience?: string
          p_intro?: string
          p_name: string
          p_phone?: string
          p_position_id: number
          p_qq_email: string
        }
        Returns: number
      }
      submit_recruit_position_request: {
        Args: {
          p_department?: string
          p_description?: string
          p_qq_email?: string
          p_salary_max?: number
          p_salary_min?: number
          p_title: string
        }
        Returns: number
      }
      transfer_group_ownership: {
        Args: { p_conversation_id: number; p_new_owner: string }
        Returns: undefined
      }
      trash_delete_content: {
        Args: { p_kind: string; p_original_id: string }
        Returns: Json
      }
      unblock_member: { Args: { target: string }; Returns: undefined }
      unhide_conversation: {
        Args: { p_conversation_id: number }
        Returns: undefined
      }
      update_my_notification_preferences: {
        Args: { p_channels: Json }
        Returns: Json
      }
      update_zhi_work_order: {
        Args: { p_admin_reply?: string; p_order_id: number; p_status: string }
        Returns: undefined
      }
      username_available: { Args: { u: string }; Returns: boolean }
      validate_approval_flow: {
        Args: { p_edges: Json; p_nodes: Json }
        Returns: Json
      }
      validate_import_rows: {
        Args: { p_event_id?: number; p_kind: string; p_rows: Json }
        Returns: Json
      }
      withdraw_friend_request: { Args: { target: string }; Returns: string }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
