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
      app_settings: {
        Row: { key: string; value: string; updated_at: string }
        Insert: { key: string; value: string; updated_at?: string }
        Update: { key?: string; value?: string; updated_at?: string }
        Relationships: []
      }
      addresses: {
        Row: {
          archived_at?: string | null
          building: string | null
          city: string
          contact_phone: string
          created_at: string
          floor: string | null
          governorate: string
          id: string
          is_default: boolean
          label: string
          landmark: string | null
          latitude: number | null
          longitude: number | null
          neighborhood: string
          notes: string | null
          street: string | null
          updated_at: string
          user_id: string
          zone_id: string | null
        }
        Insert: {
          archived_at?: string | null
          building?: string | null
          city: string
          contact_phone: string
          created_at?: string
          floor?: string | null
          governorate: string
          id?: string
          is_default?: boolean
          label: string
          landmark?: string | null
          latitude?: number | null
          longitude?: number | null
          neighborhood: string
          notes?: string | null
          street?: string | null
          updated_at?: string
          user_id: string
          zone_id?: string | null
        }
        Update: {
          archived_at?: string | null
          building?: string | null
          city?: string
          contact_phone?: string
          created_at?: string
          floor?: string | null
          governorate?: string
          id?: string
          is_default?: boolean
          label?: string
          landmark?: string | null
          latitude?: number | null
          longitude?: number | null
          neighborhood?: string
          notes?: string | null
          street?: string | null
          updated_at?: string
          user_id?: string
          zone_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "addresses_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "service_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_audit_log: {
        Row: {
          action: string
          actor_id: string | null
          after_data: Json
          before_data: Json
          created_at: string
          entity_id: string
          entity_type: string
          id: number
          reason: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          after_data?: Json
          before_data?: Json
          created_at?: string
          entity_id: string
          entity_type: string
          id?: never
          reason: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          after_data?: Json
          before_data?: Json
          created_at?: string
          entity_id?: string
          entity_type?: string
          id?: never
          reason?: string
        }
        Relationships: []
      }
      cash_settlements: {
        Row: {
          cash_collected_minor: number
          commission_amount_minor: number
          commission_rate_basis_points: number
          created_at: string
          delivery_fee_minor: number
          driver_earning_minor: number
          driver_id: string
          id: number
          idempotency_key: string
          loyalty_discount_minor: number
          order_id: string
          purchase_amount_minor: number
          settled_by: string
        }
        Insert: {
          cash_collected_minor: number
          commission_amount_minor: number
          commission_rate_basis_points: number
          created_at?: string
          delivery_fee_minor: number
          driver_earning_minor: number
          driver_id: string
          id?: never
          idempotency_key: string
          loyalty_discount_minor?: number
          order_id: string
          purchase_amount_minor: number
          settled_by: string
        }
        Update: {
          cash_collected_minor?: number
          commission_amount_minor?: number
          commission_rate_basis_points?: number
          created_at?: string
          delivery_fee_minor?: number
          driver_earning_minor?: number
          driver_id?: string
          id?: never
          idempotency_key?: string
          loyalty_discount_minor?: number
          order_id?: string
          purchase_amount_minor?: number
          settled_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_settlements_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "driver_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "cash_settlements_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_settlement_reversals: {
        Row: {
          created_at: string
          id: number
          idempotency_key: string
          reason: string
          reversed_by: string
          settlement_id: number
        }
        Insert: {
          created_at?: string
          id?: never
          idempotency_key: string
          reason: string
          reversed_by: string
          settlement_id: number
        }
        Update: {
          created_at?: string
          id?: never
          idempotency_key?: string
          reason?: string
          reversed_by?: string
          settlement_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "cash_settlement_reversals_settlement_id_fkey"
            columns: ["settlement_id"]
            isOneToOne: true
            referencedRelation: "cash_settlements"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_loyalty_accounts: {
        Row: { customer_id: string; points_balance: number; lifetime_points_earned: number; updated_at: string }
        Insert: { customer_id: string; points_balance?: number; lifetime_points_earned?: number; updated_at?: string }
        Update: { customer_id?: string; points_balance?: number; lifetime_points_earned?: number; updated_at?: string }
        Relationships: []
      }
      customer_loyalty_ledger: {
        Row: { id: number; customer_id: string; order_id: string | null; event_type: string; points_delta: number; created_at: string }
        Insert: { id?: never; customer_id: string; order_id?: string | null; event_type: string; points_delta: number; created_at?: string }
        Update: { id?: never; customer_id?: string; order_id?: string | null; event_type?: string; points_delta?: number; created_at?: string }
        Relationships: []
      }
      app_feedback: {
        Row: {
          app_version: string | null
          category: string
          client_key: string
          created_at: string
          id: string
          message: string
          platform: string | null
          user_id: string
          user_role: string
        }
        Insert: {
          app_version?: string | null
          category: string
          client_key: string
          created_at?: string
          id?: string
          message: string
          platform?: string | null
          user_id: string
          user_role: string
        }
        Update: {
          app_version?: string | null
          category?: string
          client_key?: string
          created_at?: string
          id?: string
          message?: string
          platform?: string | null
          user_id?: string
          user_role?: string
        }
        Relationships: []
      }
      app_offers: {
        Row: {
          coming_soon_text: string
          id: number
          loyalty_enabled: boolean
          updated_at: string
          updated_by: string | null
          welcome_enabled: boolean
          welcome_free_orders: number
        }
        Insert: {
          coming_soon_text?: string
          id: number
          loyalty_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
          welcome_enabled?: boolean
          welcome_free_orders?: number
        }
        Update: {
          coming_soon_text?: string
          id?: number
          loyalty_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
          welcome_enabled?: boolean
          welcome_free_orders?: number
        }
        Relationships: []
      }
      commission_policies: {
        Row: {
          id: number
          rate_basis_points: number
          updated_at: string
          updated_by: string | null
          version: number
        }
        Insert: {
          id?: number
          rate_basis_points: number
          updated_at?: string
          updated_by?: string | null
          version: number
        }
        Update: {
          id?: number
          rate_basis_points?: number
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: []
      }
      driver_invites: {
        Row: {
          auto_approve: boolean
          created_at: string
          created_by: string
          expires_at: string
          id: string
          redeemed_at: string | null
          redeemed_by: string | null
          revoked_at: string | null
          token_hash: string
        }
        Insert: {
          auto_approve?: boolean
          created_at?: string
          created_by: string
          expires_at: string
          id?: string
          redeemed_at?: string | null
          redeemed_by?: string | null
          revoked_at?: string | null
          token_hash: string
        }
        Update: {
          auto_approve?: boolean
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          redeemed_at?: string | null
          redeemed_by?: string | null
          revoked_at?: string | null
          token_hash?: string
        }
        Relationships: []
      }
      driver_profiles: {
        Row: {
          age: number | null
          approved_at: string | null
          approved_by: string | null
          created_at: string
          first_name: string | null
          is_online: boolean
          last_name: string | null
          phone_e164: string | null
          review_status: Database["public"]["Enums"]["driver_review_status"]
          service_zone_id: string | null
          updated_at: string
          user_id: string
          vehicle_description: string | null
          vehicle_type: string | null
        }
        Insert: {
          age?: number | null
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          first_name?: string | null
          is_online?: boolean
          last_name?: string | null
          phone_e164?: string | null
          review_status?: Database["public"]["Enums"]["driver_review_status"]
          service_zone_id?: string | null
          updated_at?: string
          user_id: string
          vehicle_description?: string | null
          vehicle_type?: string | null
        }
        Update: {
          age?: number | null
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          first_name?: string | null
          is_online?: boolean
          last_name?: string | null
          phone_e164?: string | null
          review_status?: Database["public"]["Enums"]["driver_review_status"]
          service_zone_id?: string | null
          updated_at?: string
          user_id?: string
          vehicle_description?: string | null
          vehicle_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "driver_profiles_service_zone_id_fkey"
            columns: ["service_zone_id"]
            isOneToOne: false
            referencedRelation: "service_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      driver_wallet_ledger: {
        Row: {
          actor_id: string | null
          amount_minor: number
          created_at: string
          driver_id: string
          entry_type: string
          id: number
          idempotency_key: string
          order_id: string | null
          reason: string
          reversal_of_entry_id: number | null
          settlement_id: number | null
        }
        Insert: {
          actor_id?: string | null
          amount_minor: number
          created_at?: string
          driver_id: string
          entry_type: string
          id?: never
          idempotency_key: string
          order_id?: string | null
          reason: string
          reversal_of_entry_id?: number | null
          settlement_id?: number | null
        }
        Update: {
          actor_id?: string | null
          amount_minor?: number
          created_at?: string
          driver_id?: string
          entry_type?: string
          id?: never
          idempotency_key?: string
          order_id?: string | null
          reason?: string
          reversal_of_entry_id?: number | null
          settlement_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "driver_wallet_ledger_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "driver_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "driver_wallet_ledger_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_wallet_ledger_reversal_of_entry_id_fkey"
            columns: ["reversal_of_entry_id"]
            isOneToOne: false
            referencedRelation: "driver_wallet_ledger"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "driver_wallet_ledger_settlement_id_fkey"
            columns: ["settlement_id"]
            isOneToOne: false
            referencedRelation: "cash_settlements"
            referencedColumns: ["id"]
          },
        ]
      }
      global_delivery_pricing: {
        Row: {
          base_fee_minor: number
          id: number
          updated_at: string
          updated_by: string | null
          version: number
        }
        Insert: {
          base_fee_minor?: number
          id?: number
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          base_fee_minor?: number
          id?: number
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string
          created_at: string
          event_type: string
          id: number
          order_id: string | null
          read_at: string | null
          recipient_id: string
          source_feedback_id: string | null
          source_event_id: number | null
          source_offer_id: string | null
          title: string
        }
        Insert: {
          body: string
          created_at?: string
          event_type: string
          id?: never
          order_id?: string | null
          read_at?: string | null
          recipient_id: string
          source_feedback_id?: string | null
          source_event_id?: number | null
          source_offer_id?: string | null
          title: string
        }
        Update: {
          body?: string
          created_at?: string
          event_type?: string
          id?: never
          order_id?: string | null
          read_at?: string | null
          recipient_id?: string
          source_feedback_id?: string | null
          source_event_id?: number | null
          source_offer_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_source_event_id_fkey"
            columns: ["source_event_id"]
            isOneToOne: false
            referencedRelation: "order_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_source_offer_id_fkey"
            columns: ["source_offer_id"]
            isOneToOne: false
            referencedRelation: "order_offers"
            referencedColumns: ["id"]
          },
        ]
      }
      push_tokens: {
        Row: {
          created_at: string
          expo_push_token: string
          platform: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          expo_push_token: string
          platform: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          expo_push_token?: string
          platform?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      web_push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          p256dh: string
          updated_at: string
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          p256dh: string
          updated_at?: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          p256dh?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      order_disputes: {
        Row: {
          created_at: string
          details: string
          id: string
          idempotency_key: string
          opened_by: string
          order_id: string
          previous_order_status: string
          reason: string
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
        }
        Insert: {
          created_at?: string
          details: string
          id?: string
          idempotency_key: string
          opened_by: string
          order_id: string
          previous_order_status: string
          reason: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Update: {
          created_at?: string
          details?: string
          id?: string
          idempotency_key?: string
          opened_by?: string
          order_id?: string
          previous_order_status?: string
          reason?: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_disputes_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_events: {
        Row: {
          actor_id: string | null
          created_at: string
          details: Json
          event_type: string
          id: number
          order_id: string
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          details?: Json
          event_type: string
          id?: never
          order_id: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          details?: Json
          event_type?: string
          id?: never
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_offers: {
        Row: {
          created_at: string
          driver_id: string
          expires_at: string
          id: string
          order_id: string
          responded_at: string | null
          status: string
        }
        Insert: {
          created_at?: string
          driver_id: string
          expires_at: string
          id?: string
          order_id: string
          responded_at?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          driver_id?: string
          expires_at?: string
          id?: string
          order_id?: string
          responded_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_offers_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          store_reject_reason: string | null
          store_last_nag_at: string | null
          store_released_at: string | null
          store_sent_at: string | null
          store_accepted_by_admin: boolean
          store_id: string | null
          store_status: string | null
          store_prep_minutes: number | null
          store_price_minor: number | null
          store_responded_at: string | null
          store_ready_at: string | null
          no_response_alerted_at: string | null
          customer_wait_alerted_at: string | null
          shopping_driver_alerted_at: string | null
          shopping_admin_alerted_at: string | null
          delivery_driver_alerted_at: string | null
          delivery_admin_alerted_at: string | null
          address_id: string | null
          base_fee_minor: number
          budget_ceiling_minor: number | null
          is_urgent: boolean
          category: string | null
          commission_policy_version: number | null
          commission_rate_basis_points: number | null
          created_at: string
          currency: string
          customer_id: string | null
          accepted_at: string | null
          delivered_at: string | null
          delivery_code_attempts: number
          delivery_code_expires_at: string | null
          delivery_code_hash: string | null
          cash_collected_minor: number | null
          delivery_note: string | null
          delivery_proof_path: string | null
          delivery_fee_minor: number
          loyalty_discount_minor: number
          loyalty_points_redeemed: number
          loyalty_discount_tier_points: number
          personal_delivery_gift_id: string | null
          welcome_free_delivery: boolean
            delivery_quote_approved_at: string | null
            delivery_quote_set_at: string | null
            delivery_quote_set_by: string | null
          driver_id: string | null
          id: string
          idempotency_key: string
          pricing_rule_version: number
          purchase_amount_minor: number | null
          purchase_approved_at: string | null
          purchased_at: string | null
          request_text: string
          status: string
          updated_at: string
          zone_id: string | null
          zone_surcharge_minor: number
        }
        Insert: {
          store_reject_reason?: string | null
          store_last_nag_at?: string | null
          store_released_at?: string | null
          store_sent_at?: string | null
          store_accepted_by_admin?: boolean
          store_id?: string | null
          store_status?: string | null
          store_prep_minutes?: number | null
          store_price_minor?: number | null
          store_responded_at?: string | null
          store_ready_at?: string | null
          no_response_alerted_at?: string | null
          customer_wait_alerted_at?: string | null
          shopping_driver_alerted_at?: string | null
          shopping_admin_alerted_at?: string | null
          delivery_driver_alerted_at?: string | null
          delivery_admin_alerted_at?: string | null
          address_id: string | null
          base_fee_minor?: number
          budget_ceiling_minor?: number
          is_urgent?: boolean
          category?: string | null
          commission_policy_version?: number | null
          commission_rate_basis_points?: number | null
          created_at?: string
          currency?: string
          customer_id: string | null
          accepted_at?: string | null
          delivered_at?: string | null
          delivery_code_attempts?: number
          delivery_code_expires_at?: string | null
          delivery_code_hash?: string | null
          cash_collected_minor?: number | null
          delivery_note?: string | null
          delivery_proof_path?: string | null
          delivery_fee_minor: number
          loyalty_discount_minor?: number
          loyalty_points_redeemed?: number
          loyalty_discount_tier_points?: number
          personal_delivery_gift_id?: string | null
          welcome_free_delivery?: boolean
            delivery_quote_approved_at?: string | null
            delivery_quote_set_at?: string | null
            delivery_quote_set_by?: string | null
          driver_id?: string | null
          id?: string
          idempotency_key: string
          pricing_rule_version?: number
          purchase_amount_minor?: number | null
          purchase_approved_at?: string | null
          purchased_at?: string | null
          request_text: string
          status?: string
          updated_at?: string
          zone_id: string | null
          zone_surcharge_minor?: number
        }
        Update: {
          store_reject_reason?: string | null
          store_last_nag_at?: string | null
          store_released_at?: string | null
          store_sent_at?: string | null
          store_accepted_by_admin?: boolean
          store_id?: string | null
          store_status?: string | null
          store_prep_minutes?: number | null
          store_price_minor?: number | null
          store_responded_at?: string | null
          store_ready_at?: string | null
          no_response_alerted_at?: string | null
          customer_wait_alerted_at?: string | null
          shopping_driver_alerted_at?: string | null
          shopping_admin_alerted_at?: string | null
          delivery_driver_alerted_at?: string | null
          delivery_admin_alerted_at?: string | null
          address_id?: string
          base_fee_minor?: number
          budget_ceiling_minor?: number
          is_urgent?: boolean
          category?: string | null
          commission_policy_version?: number | null
          commission_rate_basis_points?: number | null
          created_at?: string
          currency?: string
          customer_id?: string
          accepted_at?: string | null
          delivered_at?: string | null
          delivery_code_attempts?: number
          delivery_code_expires_at?: string | null
          delivery_code_hash?: string | null
          cash_collected_minor?: number | null
          delivery_note?: string | null
          delivery_proof_path?: string | null
          delivery_fee_minor?: number
          loyalty_discount_minor?: number
          loyalty_points_redeemed?: number
          loyalty_discount_tier_points?: number
          personal_delivery_gift_id?: string | null
          welcome_free_delivery?: boolean
            delivery_quote_approved_at?: string | null
            delivery_quote_set_at?: string | null
            delivery_quote_set_by?: string | null
          driver_id?: string | null
          id?: string
          idempotency_key?: string
          pricing_rule_version?: number
          purchase_amount_minor?: number | null
          purchase_approved_at?: string | null
          purchased_at?: string | null
          request_text?: string
          status?: string
          updated_at?: string
          zone_id?: string | null
          zone_surcharge_minor?: number
        }
        Relationships: [
          {
            foreignKeyName: "orders_address_id_fkey"
            columns: ["address_id"]
            isOneToOne: false
            referencedRelation: "addresses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "service_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_path: string | null
          created_at: string
          display_name: string
          id: string
          updated_at: string
        }
        Insert: {
          avatar_path?: string | null
          created_at?: string
          display_name?: string
          id: string
          updated_at?: string
        }
        Update: {
          avatar_path?: string | null
          created_at?: string
          display_name?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      store_items: {
        Row: {
          offer_price_minor?: number | null
          fixed_price_minor: number | null
          sold_out_until: string | null
          category: string
          created_at: string
          description: string | null
          emoji: string
          image_path: string | null
          id: string
          name: string
          sort_order: number
          store_id: string
          unit: string
        }
        Insert: {
          offer_price_minor?: number | null
          fixed_price_minor?: number | null
          sold_out_until?: string | null
          category: string
          created_at?: string
          description?: string | null
          emoji: string
          image_path?: string | null
          id?: string
          name: string
          sort_order?: number
          store_id: string
          unit: string
        }
        Update: {
          offer_price_minor?: number | null
          fixed_price_minor?: number | null
          sold_out_until?: string | null
          category?: string
          created_at?: string
          description?: string | null
          emoji?: string
          image_path?: string | null
          id?: string
          name?: string
          sort_order?: number
          store_id?: string
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_items_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_offers: {
        Row: {
          active: boolean
          created_at: string
          emoji: string
          ends_at: string | null
          id: string
          item_id: string
          need: number
          reward: string
          store_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          emoji?: string
          ends_at?: string | null
          id?: string
          item_id: string
          need: number
          reward: string
          store_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          emoji?: string
          ends_at?: string | null
          id?: string
          item_id?: string
          need?: number
          reward?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_offers_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "store_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_offers_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_owners: {
        Row: { created_at: string; phone: string | null; store_id: string; user_id: string }
        Insert: { created_at?: string; phone?: string | null; store_id: string; user_id: string }
        Update: { created_at?: string; phone?: string | null; store_id?: string; user_id?: string }
        Relationships: []
      }
      store_contacts: {
        Row: { phone: string; store_id: string; updated_at: string }
        Insert: { phone: string; store_id: string; updated_at?: string }
        Update: { phone?: string; store_id?: string; updated_at?: string }
        Relationships: []
      }
      store_invites: {
        Row: { code: string; created_at: string; created_by: string | null; expires_at: string; id: string; redeemed_at: string | null; redeemed_by: string | null; revoked_at: string | null; store_id: string }
        Insert: { code: string; created_at?: string; created_by?: string | null; expires_at?: string; id?: string; redeemed_at?: string | null; redeemed_by?: string | null; revoked_at?: string | null; store_id: string }
        Update: { code?: string; created_at?: string; created_by?: string | null; expires_at?: string; id?: string; redeemed_at?: string | null; redeemed_by?: string | null; revoked_at?: string | null; store_id?: string }
        Relationships: []
      }
      stores: {
        Row: {
          owner_accepts_orders: boolean
          paused_until: string | null
          area: string
          close_hour: number
          created_at: string
          created_by: string | null
          icon: string
          logo_path: string | null
          cover_path: string | null
          id: string
          kind: string
          name: string
          open_hour: number
          sort_order: number
          tags: string[]
          tone: string
          updated_at: string
          visible: boolean
        }
        Insert: {
          owner_accepts_orders?: boolean
          paused_until?: string | null
          area: string
          close_hour?: number
          created_at?: string
          created_by?: string | null
          icon?: string
          logo_path?: string | null
          cover_path?: string | null
          id?: string
          kind: string
          name: string
          open_hour?: number
          sort_order?: number
          tags?: string[]
          tone?: string
          updated_at?: string
          visible?: boolean
        }
        Update: {
          owner_accepts_orders?: boolean
          paused_until?: string | null
          area?: string
          close_hour?: number
          created_at?: string
          created_by?: string | null
          icon?: string
          logo_path?: string | null
          cover_path?: string | null
          id?: string
          kind?: string
          name?: string
          open_hour?: number
          sort_order?: number
          tags?: string[]
          tone?: string
          updated_at?: string
          visible?: boolean
        }
        Relationships: []
      }
      service_zones: {
        Row: {
          active: boolean
          city: string
          created_at: string
          currency: string
          delivery_surcharge_minor: number
          governorate: string
          id: string
          name: string
          neighborhood: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          city: string
          created_at?: string
          currency?: string
          delivery_surcharge_minor?: number
          governorate: string
          id?: string
          name: string
          neighborhood?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          city?: string
          created_at?: string
          currency?: string
          delivery_surcharge_minor?: number
          governorate?: string
          id?: string
          name?: string
          neighborhood?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      admin_order_list: {
        Row: Pick<Database['public']['Tables']['orders']['Row'],
          'id' | 'is_urgent' | 'customer_id' | 'address_id' | 'accepted_at' | 'delivered_at' | 'delivery_proof_path' | 'purchase_amount_minor' | 'request_text' | 'status' | 'delivery_fee_minor' | 'delivery_quote_set_at' | 'driver_id' | 'created_at' | 'cash_collected_minor' | 'delivery_note' | 'loyalty_discount_minor' | 'shopping_admin_alerted_at' | 'delivery_admin_alerted_at' | 'store_id' | 'store_status'> & { archived: boolean }
        Relationships: []
      }
    }
    Functions: {
      can_manage_order_archive: { Args: never; Returns: boolean }
      admin_set_order_archived: { Args: { p_order_id: string; p_archived: boolean }; Returns: boolean }
      admin_create_store_invite: { Args: { p_store_id: string }; Returns: string }
      redeem_store_invite: { Args: { p_code: string }; Returns: string }
      create_store_order: {
        Args: { p_store_id: string; p_idempotency_key: string; p_address_id: string; p_request_text: string; p_is_urgent: boolean; p_loyalty_discount_tier_points: number }
        Returns: string
      }
      store_list_orders: {
        Args: never
        Returns: {
          order_id: string; store_id: string; store_name: string; request_text: string; status: string; store_status: string | null
          prep_minutes: number | null; price_minor: number | null; created_at: string; driver_name: string | null; driver_phone: string | null
        }[]
      }
      store_order_history: {
        Args: { p_before?: string | null; p_limit?: number }
        Returns: {
          order_id: string; store_id: string; store_name: string; request_text: string; status: string; store_status: string | null
          prep_minutes: number | null; price_minor: number | null; created_at: string; driver_name: string | null; driver_phone: string | null
        }[]
      }
      store_respond_order: { Args: { p_order_id: string; p_accept: boolean; p_prep_minutes?: number; p_reason?: string; p_price_minor?: number }; Returns: undefined }
      nag_unanswered_store_orders: { Args: never; Returns: number }
      store_mark_order_ready: { Args: { p_order_id: string }; Returns: undefined }
      store_add_order_item: { Args: { p_order_id: string; p_text: string; p_price_minor: number }; Returns: undefined }
      store_mark_order_picked: { Args: { p_order_id: string }; Returns: undefined }
      driver_order_shops: {
        Args: never
        Returns: { order_id: string; store_id: string; name: string; area: string; phone: string | null }[]
      }
      driver_store_phones: { Args: never; Returns: { order_id: string; phone: string }[] }
      store_set_paused: { Args: { p_store_id: string; p_until: string | null }; Returns: undefined }
      store_set_owner_phone: { Args: { p_store_id: string; p_phone: string | null }; Returns: undefined }
      store_update_details: { Args: { p_store_id: string; p_area: string; p_open_hour: number; p_close_hour: number }; Returns: undefined }
      store_set_item_available: { Args: { p_item_id: string; p_available: boolean }; Returns: undefined }
      store_owner_catalog: { Args: never; Returns: Json }
      store_sales_summary: { Args: { p_today_start: string; p_week_start: string }; Returns: { today_total: number; today_count: number; week_total: number; week_count: number }[] }
      server_now: { Args: Record<PropertyKey, never>; Returns: string }
      accept_order_offer: { Args: { p_offer_id: string }; Returns: string }
      adjust_driver_wallet: {
        Args: {
          p_amount_minor: number
          p_driver_id: string
          p_idempotency_key: string
          p_reason: string
        }
        Returns: number
      }
      admin_list_users: {
        Args: never
        Returns: {
          account_suspended: boolean
          created_at: string
          display_name: string
          driver_status: Database["public"]["Enums"]["driver_review_status"] | null
          email: string
          email_confirmed: boolean
          last_sign_in_at: string | null
          roles: string[]
          user_id: string
        }[]
      }
      driver_history_summary: {
        Args: { p_today_start: string; p_week_start: string }
        Returns: {
          today_count: number; today_fees: number; today_cash: number; today_cash_count: number
          week_count: number; week_fees: number; week_cash: number; week_cash_count: number
          all_count: number; all_fees: number; all_cash: number; all_cash_count: number
        }[]
      }
      admin_order_blocks_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_find_accounts_to_block: {
        Args: { p_query: string }
        Returns: Json
      }
      admin_block_customer_orders: {
        Args: { p_user_id: string; p_reason?: string }
        Returns: Json
      }
      admin_unblock_customer_orders: {
        Args: { p_block_id: number }
        Returns: Json
      }
      admin_transfer_order_to_driver: {
        Args: { p_order_id: string; p_driver_id: string }
        Returns: string
      }
      admin_user_names: {
        Args: { p_ids: string[] }
        Returns: { user_id: string; name: string; display_name: string; email: string }[]
      }
      admin_user_counts: {
        Args: never
        Returns: { total_users: number; pending_drivers: number; suspended_users: number }[]
      }
      admin_search_users: {
        Args: {
          p_query?: string | null
          p_before_created_at?: string | null
          p_before_id?: string | null
          p_limit?: number
        }
        Returns: {
          account_suspended: boolean
          created_at: string
          display_name: string
          driver_status: Database["public"]["Enums"]["driver_review_status"] | null
          email: string
          email_confirmed: boolean
          last_sign_in_at: string | null
          roles: string[]
          user_id: string
        }[]
      }
      admin_update_user_profile: {
        Args: {
          p_display_name: string
          p_reason: string
          p_user_id: string
          p_vehicle_description: string
        }
        Returns: undefined
      }
      get_cash_reconciliation: {
        Args: { p_from: string; p_to: string }
        Returns: {
          cash_collected_total_minor: number
          commission_total_minor: number
          delivery_fee_total_minor: number
          loyalty_discount_total_minor: number
          driver_earning_total_minor: number
          purchase_total_minor: number
          settlement_count: number
        }[]
      }
      reverse_cash_settlement: {
        Args: {
          p_idempotency_key: string
          p_reason: string
          p_settlement_id: number
        }
        Returns: number
      }
      cancel_admin_order: {
        Args: { p_order_id: string; p_reason: string }
        Returns: undefined
      }
      admin_open_order_dispute: {
        Args: {
          p_order_id: string
          p_reason: string
          p_details: string
          p_idempotency_key: string
        }
        Returns: string
      }
      admin_confirm_disputed_order_delivery: {
        Args: {
          p_dispute_id: string
          p_cash_collected_minor: number
          p_resolution: string
        }
        Returns: undefined
      }
      cancel_customer_order: {
        Args: { p_order_id: string; p_reason: string }
        Returns: undefined
      }
      confirm_order_delivery: {
        Args: { p_code: string; p_order_id: string }
        Returns: boolean
      }
      admin_pause_order: { Args: { p_dispute_id: string }; Returns: undefined }
      admin_create_driver_invite: { Args: never; Returns: string }
      flag_unanswered_orders: { Args: never; Returns: number }
      get_order_driver_contact: {
        Args: { p_order_id: string }
        Returns: { display_name: string; phone: string | null }[]
      }
      confirm_order_delivered: { Args: { p_order_id: string; p_cash_collected_minor: number; p_note?: string | null }; Returns: undefined }
      confirm_order_delivery_with_photo: {
        Args: { p_order_id: string; p_proof_path: string; p_cash_collected_minor?: number | null; p_note?: string | null }
        Returns: undefined
      }
      confirm_order_purchase: {
        Args: { p_order_id: string }
        Returns: undefined
      }
      app_boot: {
        Args: { p_announcement_title?: string | null }
        Returns: Json
      }
      customer_offers_state: {
        Args: never
        Returns: Json
      }
      complete_order_purchase: {
        Args: { p_order_id: string; p_purchase_amount_minor: number }
        Returns: undefined
      }
      create_customer_order: {
        Args: {
          p_address_id: string
          p_budget_ceiling_minor?: number
          p_idempotency_key: string
          p_is_urgent?: boolean
          p_loyalty_discount_tier_points?: number
          p_request_text: string
        }
        Returns: string
      }
      admin_create_phone_order: {
        Args: { p_idempotency_key: string; p_customer_phone: string; p_city: string; p_neighborhood: string; p_landmark: string | null; p_request_text: string }
        Returns: string
      }
      admin_price_and_dispatch_checked: {
        Args: { p_order_id: string; p_fee_minor: number; p_driver_id: string | null; p_reason: string; p_expected_quote_at: string | null }
        Returns: number
      }
      admin_price_and_dispatch_order: {
        Args: { p_order_id: string; p_fee_minor: number; p_driver_id: string | null; p_reason: string }
        Returns: number
      }
      decline_order_offer: { Args: { p_offer_id: string }; Returns: undefined }
      dispatch_order: { Args: { p_order_id: string }; Returns: number }
      get_driver_cancelled_orders: {
        Args: never
        Returns: {
          cancelled_at: string | null
          created_at: string
          delivery_fee_minor: number
          id: string
          request_text: string
        }[]
      }
      get_driver_wallet_balances: {
        Args: never
        Returns: {
          balance_minor: number
          driver_id: string
        }[]
      }
      issue_delivery_code: {
        Args: { p_order_id: string }
        Returns: {
          code: string
          expires_at: string
        }[]
      }
      mark_app_feedback_alerts_read: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mark_notification_read: {
        Args: { p_notification_id: number }
        Returns: undefined
      }
      mark_all_notifications_read: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      open_order_dispute: {
        Args: {
          p_details: string
          p_idempotency_key: string
          p_order_id: string
          p_reason: string
        }
        Returns: string
      }
      record_order_purchase: {
        Args: { p_order_id: string; p_purchase_amount_minor: number }
        Returns: string
      }
      delete_customer_address: {
        Args: { p_address_id: string }
        Returns: string
      }
      save_customer_address: {
        Args: { p_address_id: string | null; p_label: string; p_city: string; p_neighborhood: string; p_landmark: string | null; p_contact_phone: string; p_governorate?: string }
        Returns: Database['public']['Tables']['addresses']['Row']
      }
      register_push_token: {
        Args: { p_expo_push_token: string; p_platform: string }
        Returns: undefined
      }
      redeem_driver_invite: {
        Args: { p_token: string; p_vehicle_description?: string }
        Returns: Database["public"]["Enums"]["driver_review_status"]
      }
      resolve_order_dispute: {
        Args: { p_dispute_id: string; p_resolution: string }
        Returns: string
      }
      respond_purchase_approval: {
        Args: { p_approved: boolean; p_order_id: string }
        Returns: string
      }
      reverse_driver_wallet_entry: {
        Args: {
          p_entry_id: number
          p_idempotency_key: string
          p_reason: string
        }
        Returns: number
      }
      review_driver_application: {
        Args: { p_approved: boolean; p_user_id: string }
        Returns: Database["public"]["Enums"]["driver_review_status"]
      }
      set_commission_rate: {
        Args: { p_rate_basis_points: number; p_reason: string }
        Returns: number
      }
      submit_driver_application: {
        Args: {
          p_age: number
          p_first_name: string
          p_last_name: string
          p_phone: string
          p_vehicle_type?: string
        }
        Returns: Database["public"]["Enums"]["driver_review_status"]
      }
      submit_app_feedback: {
        Args: { p_client_key: string; p_category: string; p_message: string; p_app_version?: string; p_platform?: string }
        Returns: string
      }
      set_loyalty_offer: {
        Args: { p_enabled: boolean; p_coming_soon_text: string; p_reason: string }
        Returns: undefined
      }
      set_welcome_offer: {
        Args: { p_enabled: boolean; p_free_orders: number; p_reason: string }
        Returns: undefined
      }
      phone_login_method: {
        Args: { p_phone: string }
        Returns: string
      }
      my_password_set: {
        Args: never
        Returns: boolean
      }
      admin_announcement_overview: { Args: never; Returns: Json }
      admin_send_announcement: { Args: { p_title: string; p_body: string; p_audience: string }; Returns: Json }
      admin_find_announcement_customers: { Args: { p_query: string }; Returns: Json }
      admin_send_announcement_to_customer: { Args: { p_title: string; p_body: string; p_user_id: string }; Returns: Json }
      admin_store_manager: { Args: { p_store_id: string }; Returns: Json }
      admin_set_store_manager: { Args: { p_store_id: string; p_phone: string }; Returns: Json }
      admin_clear_store_manager: { Args: { p_store_id: string }; Returns: undefined }
      admin_store_managers: { Args: { p_store_id: string }; Returns: Json }
      admin_add_store_manager: { Args: { p_store_id: string; p_phone: string }; Returns: Json }
      admin_add_store_manager_account: { Args: { p_store_id: string; p_user_id: string }; Returns: Json }
      admin_send_order_to_store: { Args: { p_order_id: string; p_store_id: string; p_fee_minor: number; p_driver_id: string | null; p_reason: string; p_expected_quote_at: string | null; p_request_text?: string | null }; Returns: number }
      admin_stores_for_order: { Args: never; Returns: Json }
      admin_step_order_for_driver: { Args: { p_order_id: string; p_amount_minor?: number | null; p_note?: string | null }; Returns: string }
      admin_driver_delivery_fees: { Args: never; Returns: Json }
      admin_find_store_owner_accounts: { Args: { p_store_id: string; p_query: string }; Returns: Json }
      admin_remove_store_manager: { Args: { p_store_id: string; p_user_id: string }; Returns: Json }
      my_store: { Args: never; Returns: Json }
      my_store_orders: { Args: never; Returns: Json }
      my_store_respond_order: { Args: { p_order_id: string; p_accept: boolean; p_prep_minutes?: number | null; p_price_minor?: number | null; p_reason?: string | null }; Returns: string }
      my_store_mark_order_ready: { Args: { p_order_id: string }; Returns: string }
      my_store_hand_order: { Args: { p_order_id: string }; Returns: string }
      driver_cancel_order: { Args: { p_order_id: string; p_reason: string }; Returns: undefined }
      driver_collect_store_order: { Args: { p_order_id: string; p_amount_minor?: number | null }; Returns: string }
      my_admin_duty: { Args: never; Returns: boolean }
      set_my_admin_duty: { Args: { p_available: boolean }; Returns: boolean }
      is_app_owner: { Args: never; Returns: boolean }
      owner_list_admins: { Args: never; Returns: Json }
      owner_find_accounts: { Args: { p_query: string }; Returns: Json }
      owner_add_admin: { Args: { p_user_id: string }; Returns: Json }
      owner_remove_admin: { Args: { p_user_id: string }; Returns: Json }
      owner_remove_driver: { Args: { p_user_id: string }; Returns: boolean }
      my_admin_access: { Args: never; Returns: Json }
      vote_on_feature: { Args: { p_feature: string; p_liked: boolean }; Returns: boolean }
      my_feature_vote: { Args: { p_feature: string }; Returns: boolean | null }
      owner_feature_votes: { Args: { p_feature: string }; Returns: Json }
      owner_feature_vote_list: { Args: { p_feature: string }; Returns: Json }
      owner_delivery_analytics: { Args: { p_from: string; p_to: string; p_detail?: string }; Returns: Json }
      owner_delivery_totals: { Args: { p_from?: string | null; p_to?: string | null }; Returns: Json }
      owner_admin_activity: { Args: { p_admin?: string; p_kind?: string; p_before?: number; p_limit?: number }; Returns: Json }
      owner_set_admin_permission: { Args: { p_user_id: string; p_permission: string; p_allowed: boolean }; Returns: Json }
      owner_set_admin_duty: { Args: { p_user_id: string; p_available: boolean }; Returns: Json }
      driver_store_flow: { Args: never; Returns: { order_id: string; store_status: string; prep_minutes: number | null; price_minor: number | null; responded_at: string | null; ready_at: string | null }[] }
      admin_set_store_owner_accepts: { Args: { p_store_id: string; p_on: boolean }; Returns: boolean }
      admin_accept_store_order: { Args: { p_order_id: string; p_prep_minutes: number; p_price_minor: number }; Returns: string }
      admin_continue_store_order: { Args: { p_order_id: string }; Returns: number }
      admin_ring_store_order: { Args: { p_order_id: string }; Returns: Json }
      my_store_save_item: { Args: { p_item_id: string | null; p_name: string; p_category: string; p_unit: string; p_price_minor: number | null; p_image_path?: string | null; p_set_image?: boolean }; Returns: string }
      my_store_set_item_hidden: { Args: { p_item_id: string; p_hidden: boolean }; Returns: undefined }
      my_store_update_info: { Args: { p_open_hour: number; p_close_hour: number; p_area: string; p_phone: string }; Returns: undefined }
      get_app_look: { Args: never; Returns: Json }
      set_app_look: { Args: { p_living: boolean }; Returns: Json }
      get_delivery_status: { Args: never; Returns: Json }
      set_top_ordered: { Args: { p_enabled: boolean }; Returns: Json }
      set_home_deals: { Args: { p_enabled: boolean }; Returns: Json }
      report_app_update: { Args: { p_device_id: string; p_report: Json }; Returns: Json }
      owner_app_update_stats: { Args: { p_days?: number }; Returns: Json }
      owner_app_update_search: { Args: { p_query: string }; Returns: Json }
      get_app_update_mode: { Args: Record<PropertyKey, never>; Returns: Json }
      owner_set_app_update_mode: { Args: { p_mode: string; p_reports?: boolean }; Returns: Json }
      set_delivery_time_offer: { Args: { p_enabled: boolean; p_from_minute: number; p_to_minute: number; p_fee_minor: number }; Returns: Json }
      admin_order_timed_delivery_fee: { Args: { p_order_id: string }; Returns: number | null }
      set_delivery_hours: { Args: { p_open_minute: number; p_close_minute: number }; Returns: Json }
      set_delivery_open: { Args: { p_open: boolean }; Returns: Json }
      get_download_page_counts: {
        Args: never
        Returns: Json
      }
      admin_find_gift_customers: {
        Args: { p_query: string }
        Returns: { customer_id: string; customer_name: string; phone_tail: string | null; has_gift: boolean }[]
      }
      admin_grant_delivery_gift: {
        Args: { p_customer_id: string; p_request_id: string }
        Returns: string
      }
      get_my_delivery_offer: {
        Args: never
        Returns: { enabled: boolean; free_orders: number; remaining: number; order_ids: string[]; started_at: string | null; gift_id: string | null }[]
      }
      get_welcome_offer: {
        Args: never
        Returns: { enabled: boolean; free_orders: number; remaining: number; order_ids: string[]; started_at: string | null }[]
      }
      set_global_delivery_fee: {
        Args: { p_fee_minor: number; p_reason: string }
        Returns: number
      }
      set_zone_delivery_surcharge: {
        Args: { p_fee_minor: number; p_reason: string; p_zone_id: string }
        Returns: undefined
      }
      settle_cash_order: {
        Args: { p_idempotency_key: string; p_order_id: string }
        Returns: number
      }
      set_order_delivery_quote: {
        Args: { p_fee_minor: number; p_order_id: string; p_reason: string }
        Returns: undefined
      }
      respond_delivery_quote: {
        Args: { p_approved: boolean; p_order_id: string }
        Returns: string
      }
      start_order_delivery: { Args: { p_order_id: string }; Returns: undefined }
      start_order_shopping: { Args: { p_order_id: string }; Returns: undefined }
      top_up_driver_wallet: {
        Args: {
          p_amount_minor: number
          p_driver_id: string
          p_idempotency_key: string
          p_reason: string
        }
        Returns: number
      }
    }
    Enums: {
      app_role: "customer" | "driver_pending" | "driver" | "super_admin"
      driver_review_status: "pending" | "approved" | "suspended" | "rejected"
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
    Enums: {
      app_role: ["customer", "driver_pending", "driver", "super_admin"],
      driver_review_status: ["pending", "approved", "suspended", "rejected"],
    },
  },
} as const
