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
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      app_user_access: {
        Row: {
          created_at: string
          email: string
          last_login_at: string | null
          reviewed_at: string | null
          role: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          email: string
          last_login_at?: string | null
          reviewed_at?: string | null
          role?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string
          last_login_at?: string | null
          reviewed_at?: string | null
          role?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      arbitrage_forecasts: {
        Row: {
          hi: number
          lo: number
          made_on: string
          model: string
          p50: number
          series: string
          target_date: string
          updated_at: string
        }
        Insert: {
          hi: number
          lo: number
          made_on: string
          model: string
          p50: number
          series: string
          target_date: string
          updated_at?: string
        }
        Update: {
          hi?: number
          lo?: number
          made_on?: string
          model?: string
          p50?: number
          series?: string
          target_date?: string
          updated_at?: string
        }
        Relationships: []
      }
      dashboard_settings: {
        Row: {
          bih_share: number
          curve_distortion: number
          curve_shift: number
          domestic_production: number
          id: string
          range_future_days: number
          range_past_days: number
          updated_at: string
          use_polynomial: boolean
        }
        Insert: {
          bih_share?: number
          curve_distortion?: number
          curve_shift?: number
          domestic_production?: number
          id?: string
          range_future_days?: number
          range_past_days?: number
          updated_at?: string
          use_polynomial?: boolean
        }
        Update: {
          bih_share?: number
          curve_distortion?: number
          curve_shift?: number
          domestic_production?: number
          id?: string
          range_future_days?: number
          range_past_days?: number
          updated_at?: string
          use_polynomial?: boolean
        }
        Relationships: []
      }
      entsog_daily_cache: {
        Row: {
          fetched_at: string
          gas_day: string
          records: Json
          series_key: string
        }
        Insert: {
          fetched_at?: string
          gas_day: string
          records: Json
          series_key: string
        }
        Update: {
          fetched_at?: string
          gas_day?: string
          records?: Json
          series_key?: string
        }
        Relationships: []
      }
      entsog_reference_cache: {
        Row: {
          cache_key: string
          fetched_at: string
          payload: Json
        }
        Insert: {
          cache_key: string
          fetched_at?: string
          payload: Json
        }
        Update: {
          cache_key?: string
          fetched_at?: string
          payload?: Json
        }
        Relationships: []
      }
      hub_price_history: {
        Row: {
          delivery_date: string
          fetched_at: string
          final: boolean
          hub: string
          label: string | null
          price_eur_mwh: number
          source: string
        }
        Insert: {
          delivery_date: string
          fetched_at?: string
          final: boolean
          hub: string
          label?: string | null
          price_eur_mwh: number
          source?: string
        }
        Update: {
          delivery_date?: string
          fetched_at?: string
          final?: boolean
          hub?: string
          label?: string | null
          price_eur_mwh?: number
          source?: string
        }
        Relationships: []
      }
      met_hu_nominations: {
        Row: {
          created_at: string
          gas_day: string
          nominated_mwh: number
          updated_at: string
          updated_by: string | null
          updated_by_email: string
        }
        Insert: {
          created_at?: string
          gas_day: string
          nominated_mwh: number
          updated_at?: string
          updated_by?: string | null
          updated_by_email: string
        }
        Update: {
          created_at?: string
          gas_day?: string
          nominated_mwh?: number
          updated_at?: string
          updated_by?: string | null
          updated_by_email?: string
        }
        Relationships: []
      }
      newsletter_d1_forecasts: {
        Row: {
          demand_mcm: number | null
          forecast_for: string
          kkd_booked_mcm: number | null
          made_on: string
          net_mcm: number
          temperature_c: number | null
          updated_at: string
        }
        Insert: {
          demand_mcm?: number | null
          forecast_for: string
          kkd_booked_mcm?: number | null
          made_on: string
          net_mcm: number
          temperature_c?: number | null
          updated_at?: string
        }
        Update: {
          demand_mcm?: number | null
          forecast_for?: string
          kkd_booked_mcm?: number | null
          made_on?: string
          net_mcm?: number
          temperature_c?: number | null
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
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
