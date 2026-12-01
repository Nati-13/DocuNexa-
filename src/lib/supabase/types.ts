export type UserPlan =
  | 'free'
  | 'weekly'
  | 'weekly_pro'
  | 'monthly'
  | 'monthly_pro'
  | 'yearly'
  | 'yearly_pro'
  | 'ad_free';

export type Profile = {
  id: string; // uuid
  email: string;
  plan: UserPlan;
  subscription_expires_at?: string | null;
  subscription_started_at?: string | null;
  is_lifetime_ad_free?: boolean;
  is_suspended?: boolean;
  created_at: string;
  updated_at: string;
};

export type AnalyticsEventType = 'pageview' | 'signup' | 'login';

export type DbAnalyticsEvent = {
  id: string; // uuid
  event_type: AnalyticsEventType;
  path: string;
  country_code: string | null;
  visitor_id_hash: string;
  user_id: string | null;
  created_at: string;
};

export type PaymentOrderStatus =
  | 'pending'
  | 'detected'
  | 'confirmed'
  | 'expired'
  | 'amount_mismatch'
  | 'late_payment'
  | 'cancelled'
  | 'ambiguous';

export type CouponDiscountType = 'percent' | 'fixed_usdt';

export type PaymentNetwork = 'Polygon' | 'Aptos' | 'TRON' | 'Bybit_UID';
export type PaymentCurrency = 'USDT' | 'USDC';

export type DbPaymentOrder = {
  id: string; // uuid
  user_id: string; // uuid
  order_id: string;
  product: string;
  plan_id?: string | null;
  subscription_duration_days?: number | null;
  base_amount_usd: number | string;
  payment_amount_usdt: number | string;
  currency: PaymentCurrency;
  network: PaymentNetwork;
  destination_address: string;
  status: PaymentOrderStatus;
  expires_at: string;
  created_at: string;
  detected_at: string | null;
  confirmed_at: string | null;
  bybit_deposit_id: string | null;
  tx_id: string | null;
  block_hash: string | null;
  confirmations: number | null;
  received_amount: number | string | null;
  failure_reason: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
  updated_at: string;
  coupon_id?: string | null;
  coupon_code?: string | null;
  discount_type?: CouponDiscountType | null;
  discount_amount_usdt?: number | string;
  original_amount_usd?: number | string;
  final_amount_usdt?: number | string;
};

export type DbCoupon = {
  id: string; // uuid
  code: string;
  discount_type: CouponDiscountType;
  discount_value: number | string;
  active: boolean;
  starts_at: string | null;
  expires_at: string | null;
  max_redemptions: number | null;
  max_redemptions_per_user: number;
  max_unique_users?: number | null;
  redemption_count: number;
  applicable_plan_ids?: string[] | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type DbCouponRedemption = {
  id: string; // uuid
  coupon_id: string;
  user_id: string;
  payment_order_id: string;
  discount_amount_usdt: number | string;
  redeemed_at: string;
};

export type ToolAccessMode = 'public' | 'signup_required';

export type DbToolAccessSetting = {
  tool_id: string;
  access_mode: ToolAccessMode;
  description: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type SupportCategory =
  | 'Account'
  | 'Payments'
  | 'PDF Tools'
  | 'Coupon'
  | 'Bug Report'
  | 'Other';

export type SupportStatus = 'open' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed';
export type SupportPriority = 'normal' | 'high' | 'urgent';

export type TelegramDeliveryStatus = 'pending' | 'delivered' | 'failed' | 'resolved';
export type TelegramTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export type DbTelegramSupportTicket = {
  id: string; // uuid
  ticket_ref: string;
  update_id: string | null;
  customer_chat_id: string;
  customer_message_id: string | null;
  customer_user_id: string | null;
  customer_name: string | null;
  customer_username: string | null;
  message_text: string;
  category: string | null;
  ticket_status: TelegramTicketStatus | null;
  metadata: Json | null;
  has_media: boolean | null;
  media_type: string | null;
  delivery_status: TelegramDeliveryStatus;
  owner_chat_id: string | null;
  owner_message_id: string | null;
  delivery_attempts: number;
  last_error: string | null;
  customer_acknowledged: boolean | null;
  created_at: string;
  updated_at: string;
  delivered_at: string | null;
  resolved_at: string | null;
};

export type DbSupportTicket = {
  id: string; // uuid
  user_id: string | null;
  name: string;
  email: string;
  category: SupportCategory;
  subject: string;
  message: string;
  status: SupportStatus;
  priority?: SupportPriority;
  assigned_to?: string | null;
  assigned_at?: string | null;
  first_human_response_at?: string | null;
  admin_notes: string | null;
  ticket_ref?: string | null;
  channel?: 'web' | 'widget' | 'telegram' | null;
  telegram_chat_id?: string | null;
  created_at: string;
  updated_at: string;
};

export type DbAdminUser = {
  user_id: string;
  created_at: string;
};

export type DbAdminAuditLog = {
  id: string; // uuid
  admin_user_id: string | null;
  action: string;
  target_user_id: string | null;
  target_payment_id: string | null;
  target_coupon_id: string | null;
  metadata: Json;
  reason: string | null;
  created_at: string;
};

export type DbAdminIpAccessRule = {
  id: string;
  rule_type: 'allow' | 'block';
  network_cidr: string;
  address_family: 4 | 6;
  prefix_length: number;
  reason: string;
  mode: 'dry_run';
  created_by: string | null;
  created_at: string;
  expires_at: string | null;
  revoked_by: string | null;
  revoked_at: string | null;
  revocation_reason: string | null;
};

export type DbAdminIpAccessEvent = {
  id: string;
  event_type: 'rule_created' | 'rule_revoked';
  rule_id: string | null;
  rule_type: 'allow' | 'block';
  network_cidr: string;
  actor_user_id: string | null;
  reason: string;
  occurred_at: string;
};

export type DbAccountLoginAttempt = {
  email: string;
  failed_attempts: number;
  last_failed_at: string | null;
  is_locked: boolean;
  locked_at: string | null;
  locked_reason: string | null;
  unlocked_at: string | null;
  unlocked_by: string | null;
  last_ip: string | null;
  created_at: string;
  updated_at: string;
};

export type DbLegalAcceptance = {
  id: string; // uuid
  user_id: string; // uuid
  terms_version: string;
  privacy_version: string;
  policy_scope: string;
  accepted_at: string;
  created_at: string;
};

export type DbPasswordReset = {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  used_at: string | null;
  ip_address: string | null;
  created_at: string;
};

export type DbRateLimit = {
  key: string;
  count: number;
  window_start: string;
};

export type DbAdminTelegramIdentity = {
  id: string; // uuid
  admin_user_id: string; // uuid
  telegram_user_id: number; // bigint
  telegram_username: string | null;
  status: 'active' | 'revoked';
  enrolled_by: string; // uuid
  enrolled_at: string;
  created_at: string;
  updated_at: string;
  revoked_by?: string | null;
  revoked_at?: string | null;
  revocation_reason?: string | null;
};

export type DbAdminTelegramEnrollmentChallenge = {
  id: string; // uuid
  admin_user_id: string; // uuid
  challenge_token_hash: string;
  created_by: string; // uuid
  expires_at: string;
  claimed_at: string | null;
  claimed_by_telegram_user_id: number | null; // bigint
  status: 'pending' | 'claimed' | 'expired' | 'revoked';
  created_at: string;
};

export type TelegramOutboxStatus = 'pending' | 'leased' | 'sent' | 'failed' | 'dead_letter';

export type DbTelegramOutbox = {
  id: string; // uuid
  idempotency_key: string;
  update_id: string | null;
  chat_id: number; // bigint
  ticket_id: string | null; // uuid
  action_type: string;
  payload: Json;
  status: TelegramOutboxStatus;
  attempt_count: number;
  max_attempts: number;
  last_error: string | null;
  next_attempt_at: string;
  delivery_fencing_token: string | null; // uuid
  lease_expires_at: string | null;
  created_at: string;
  delivered_at: string | null;
};

export type DbSupportConversation = {
  id: string; // uuid
  ticket_id: string; // uuid
  channel: 'web' | 'widget' | 'telegram';
  session_id: string | null;
  telegram_chat_id: number | null; // bigint
  created_at: string;
  updated_at: string;
};

export type DbSupportChatMessage = {
  id: string; // uuid
  conversation_id: string; // uuid
  sender_role: 'customer' | 'agent' | 'system' | 'ai';
  sender_channel: 'web' | 'widget' | 'telegram';
  message_text: string;
  source_identifier: string | null;
  metadata: Json | null;
  created_at: string;
};

export type DbConsumedPaymentEvidence = {
  id: string; // uuid
  order_id: string; // uuid
  chain_id: number;
  token_contract: string;
  tx_hash: string;
  log_index: number;
  payer_address: string;
  recipient_address: string;
  amount_atomic: number | string;
  block_number: number;
  block_hash: string;
  block_timestamp: string;
  confirmation_depth: number;
  consumed_at: string;
  verifier_metadata: Json | null;
};

export type ProvisionalObservationStatus =
  | 'observed'
  | 'consumed'
  | 'rejected'
  | 'expired'
  | 'orphaned_reorg'
  | 'quarantined';

export type DbProvisionalPaymentObservation = {
  id: string; // uuid
  order_id: string; // uuid
  chain_id: number;
  token_contract: string;
  tx_hash: string;
  log_index: number;
  from_address: string;
  to_address: string;
  amount_atomic: number | string;
  block_number: number;
  block_hash: string;
  block_timestamp: string;
  confirmations: number;
  status: ProvisionalObservationStatus;
  created_at: string;
  updated_at: string;
  expires_at: string;
  rejection_reason: string | null;
};

export type DbProvisionalObservationHistory = {
  id: string; // uuid
  observation_id: string; // uuid
  event_type: string;
  prior_block_number: number | null;
  prior_block_hash: string | null;
  prior_block_timestamp: string | null;
  prior_status: string | null;
  new_block_number: number;
  new_block_hash: string;
  new_block_timestamp: string;
  new_status: string;
  observed_confirmations: number;
  metadata: Json | null;
  created_at: string;
};

export type PaymentAdjustmentType =
  | 'reorg_compensation'
  | 'chargeback_reversal'
  | 'manual_refund'
  | 'administrative_credit';

export type DbPaymentAccountingAdjustment = {
  id: string; // uuid
  order_id: string; // uuid
  evidence_id: string; // uuid
  adjustment_type: PaymentAdjustmentType;
  amount_atomic: number | string;
  reason: string | null;
  created_by: string | null; // uuid
  created_at: string;
};

export type DbTelegramProcessedUpdate = {
  update_id: string;
  status?: 'processing' | 'completed' | 'failed' | null;
  processing_fencing_token?: string | null;
  received_at?: string | null;
  claimed_at?: string | null;
  lease_expires_at?: string | null;
  processed_at?: string;
};

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: Profile;
        Insert: {
          id: string;
          email: string;
          plan?: UserPlan;
          subscription_expires_at?: string | null;
          subscription_started_at?: string | null;
          is_lifetime_ad_free?: boolean;
          is_suspended?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          plan?: UserPlan;
          subscription_expires_at?: string | null;
          subscription_started_at?: string | null;
          is_lifetime_ad_free?: boolean;
          is_suspended?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      payment_orders: {
        Row: DbPaymentOrder;
        Insert: {
          id?: string;
          user_id: string;
          order_id: string;
          product?: string;
          plan_id?: string | null;
          subscription_duration_days?: number | null;
          base_amount_usd?: number | string;
          payment_amount_usdt: number | string;
          currency?: PaymentCurrency;
          network?: PaymentNetwork;
          destination_address: string;
          status?: PaymentOrderStatus;
          expires_at: string;
          created_at?: string;
          detected_at?: string | null;
          confirmed_at?: string | null;
          bybit_deposit_id?: string | null;
          tx_id?: string | null;
          block_hash?: string | null;
          confirmations?: number | null;
          received_amount?: number | string | null;
          failure_reason?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          review_notes?: string | null;
          updated_at?: string;
          coupon_id?: string | null;
          coupon_code?: string | null;
          discount_type?: CouponDiscountType | null;
          discount_amount_usdt?: number | string;
          original_amount_usd?: number | string;
          final_amount_usdt?: number | string;
        };
        Update: {
          id?: string;
          user_id?: string;
          order_id?: string;
          product?: string;
          plan_id?: string | null;
          subscription_duration_days?: number | null;
          base_amount_usd?: number | string;
          payment_amount_usdt?: number | string;
          currency?: PaymentCurrency;
          network?: PaymentNetwork;
          destination_address?: string;
          status?: PaymentOrderStatus;
          expires_at?: string;
          created_at?: string;
          detected_at?: string | null;
          confirmed_at?: string | null;
          bybit_deposit_id?: string | null;
          tx_id?: string | null;
          block_hash?: string | null;
          confirmations?: number | null;
          received_amount?: number | string | null;
          failure_reason?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          review_notes?: string | null;
          updated_at?: string;
          coupon_id?: string | null;
          coupon_code?: string | null;
          discount_type?: CouponDiscountType | null;
          discount_amount_usdt?: number | string;
          original_amount_usd?: number | string;
          final_amount_usdt?: number | string;
        };
        Relationships: [];
      };
      coupons: {
        Row: DbCoupon;
        Insert: {
          id?: string;
          code: string;
          discount_type?: CouponDiscountType;
          discount_value: number | string;
          active?: boolean;
          starts_at?: string | null;
          expires_at?: string | null;
          max_redemptions?: number | null;
          max_redemptions_per_user?: number;
          max_unique_users?: number | null;
          redemption_count?: number;
          applicable_plan_ids?: string[] | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          discount_type?: CouponDiscountType;
          discount_value?: number | string;
          active?: boolean;
          starts_at?: string | null;
          expires_at?: string | null;
          max_redemptions?: number | null;
          max_redemptions_per_user?: number;
          max_unique_users?: number | null;
          redemption_count?: number;
          applicable_plan_ids?: string[] | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      coupon_redemptions: {
        Row: DbCouponRedemption;
        Insert: {
          id?: string;
          coupon_id: string;
          user_id: string;
          payment_order_id: string;
          discount_amount_usdt?: number | string;
          redeemed_at?: string;
        };
        Update: {
          id?: string;
          coupon_id?: string;
          user_id?: string;
          payment_order_id?: string;
          discount_amount_usdt?: number | string;
          redeemed_at?: string;
        };
        Relationships: [];
      };
      admin_users: {
        Row: DbAdminUser;
        Insert: {
          user_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      admin_audit_logs: {
        Row: DbAdminAuditLog;
        Insert: {
          id?: string;
          admin_user_id?: string | null;
          action: string;
          target_user_id?: string | null;
          target_payment_id?: string | null;
          target_coupon_id?: string | null;
          metadata?: Json;
          reason?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          admin_user_id?: string | null;
          action?: string;
          target_user_id?: string | null;
          target_payment_id?: string | null;
          target_coupon_id?: string | null;
          metadata?: Json;
          reason?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      admin_ip_access_rules: {
        Row: DbAdminIpAccessRule;
        Insert: {
          id?: string;
          rule_type: 'allow' | 'block';
          network_cidr: string;
          address_family: 4 | 6;
          prefix_length: number;
          reason: string;
          mode?: 'dry_run';
          created_by?: string | null;
          created_at?: string;
          expires_at?: string | null;
          revoked_by?: string | null;
          revoked_at?: string | null;
          revocation_reason?: string | null;
        };
        Update: {
          rule_type?: 'allow' | 'block';
          network_cidr?: string;
          address_family?: 4 | 6;
          prefix_length?: number;
          reason?: string;
          mode?: 'dry_run';
          expires_at?: string | null;
          revoked_by?: string | null;
          revoked_at?: string | null;
          revocation_reason?: string | null;
        };
        Relationships: [];
      };
      admin_ip_access_events: {
        Row: DbAdminIpAccessEvent;
        Insert: {
          id?: string;
          event_type: 'rule_created' | 'rule_revoked';
          rule_id?: string | null;
          rule_type: 'allow' | 'block';
          network_cidr: string;
          actor_user_id?: string | null;
          reason: string;
          occurred_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      password_resets: {
        Row: DbPasswordReset;
        Insert: {
          id?: string;
          user_id: string;
          token_hash: string;
          expires_at: string;
          used_at?: string | null;
          ip_address?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          token_hash?: string;
          expires_at?: string;
          used_at?: string | null;
          ip_address?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      analytics_events: {
        Row: DbAnalyticsEvent;
        Insert: {
          id?: string;
          event_type: AnalyticsEventType;
          path: string;
          country_code?: string | null;
          visitor_id_hash: string;
          user_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          event_type?: AnalyticsEventType;
          path?: string;
          country_code?: string | null;
          visitor_id_hash?: string;
          user_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      support_tickets: {
        Row: DbSupportTicket;
        Insert: {
          id?: string;
          user_id?: string | null;
          name: string;
          email: string;
          category: SupportCategory;
          subject: string;
          message: string;
          status?: SupportStatus;
          priority?: SupportPriority;
          assigned_to?: string | null;
          assigned_at?: string | null;
          first_human_response_at?: string | null;
          admin_notes?: string | null;
          ticket_ref?: string | null;
          channel?: 'web' | 'widget' | 'telegram' | null;
          telegram_chat_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string | null;
          name?: string;
          email?: string;
          category?: SupportCategory;
          subject?: string;
          message?: string;
          status?: SupportStatus;
          priority?: SupportPriority;
          assigned_to?: string | null;
          assigned_at?: string | null;
          first_human_response_at?: string | null;
          admin_notes?: string | null;
          ticket_ref?: string | null;
          channel?: 'web' | 'widget' | 'telegram' | null;
          telegram_chat_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      telegram_support_mappings: {
        Row: {
          owner_message_id: string;
          customer_chat_id: string;
          customer_message_id: string | null;
          customer_user_id: string | null;
          customer_name: string | null;
          ticket_ref: string;
          created_at: string;
        };
        Insert: {
          owner_message_id: string;
          customer_chat_id: string;
          customer_message_id?: string | null;
          customer_user_id?: string | null;
          customer_name?: string | null;
          ticket_ref: string;
          created_at?: string;
        };
        Update: {
          owner_message_id?: string;
          customer_chat_id?: string;
          customer_message_id?: string | null;
          customer_user_id?: string | null;
          customer_name?: string | null;
          ticket_ref?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      telegram_processed_updates: {
        Row: DbTelegramProcessedUpdate;
        Insert: {
          update_id: string;
          status?: 'processing' | 'completed' | 'failed' | null;
          processing_fencing_token?: string | null;
          received_at?: string | null;
          claimed_at?: string | null;
          lease_expires_at?: string | null;
          processed_at?: string;
        };
        Update: {
          update_id?: string;
          status?: 'processing' | 'completed' | 'failed' | null;
          processing_fencing_token?: string | null;
          received_at?: string | null;
          claimed_at?: string | null;
          lease_expires_at?: string | null;
          processed_at?: string;
        };
        Relationships: [];
      };
      telegram_support_tickets: {
        Row: DbTelegramSupportTicket;
        Insert: {
          id?: string;
          ticket_ref: string;
          update_id?: string | null;
          customer_chat_id: string;
          customer_message_id?: string | null;
          customer_user_id?: string | null;
          customer_name?: string | null;
          customer_username?: string | null;
          message_text: string;
          category?: string | null;
          ticket_status?: TelegramTicketStatus | null;
          metadata?: Json | null;
          has_media?: boolean | null;
          media_type?: string | null;
          delivery_status?: TelegramDeliveryStatus;
          owner_chat_id?: string | null;
          owner_message_id?: string | null;
          delivery_attempts?: number;
          last_error?: string | null;
          customer_acknowledged?: boolean | null;
          created_at?: string;
          updated_at?: string;
          delivered_at?: string | null;
          resolved_at?: string | null;
        };
        Update: {
          id?: string;
          ticket_ref?: string;
          update_id?: string | null;
          customer_chat_id?: string;
          customer_message_id?: string | null;
          customer_user_id?: string | null;
          customer_name?: string | null;
          customer_username?: string | null;
          message_text?: string;
          category?: string | null;
          ticket_status?: TelegramTicketStatus | null;
          metadata?: Json | null;
          has_media?: boolean | null;
          media_type?: string | null;
          delivery_status?: TelegramDeliveryStatus;
          owner_chat_id?: string | null;
          owner_message_id?: string | null;
          delivery_attempts?: number;
          last_error?: string | null;
          customer_acknowledged?: boolean | null;
          created_at?: string;
          updated_at?: string;
          delivered_at?: string | null;
          resolved_at?: string | null;
        };
        Relationships: [];
      };
      legal_acceptances: {
        Row: DbLegalAcceptance;
        Insert: {
          id?: string;
          user_id: string;
          terms_version: string;
          privacy_version: string;
          policy_scope?: string;
          accepted_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          terms_version?: string;
          privacy_version?: string;
          policy_scope?: string;
          accepted_at?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      tool_access_settings: {
        Row: DbToolAccessSetting;
        Insert: {
          tool_id: string;
          access_mode?: ToolAccessMode;
          description?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          tool_id?: string;
          access_mode?: ToolAccessMode;
          description?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      admin_telegram_identities: {
        Row: DbAdminTelegramIdentity;
        Insert: {
          id?: string;
          admin_user_id: string;
          telegram_user_id: number;
          telegram_username?: string | null;
          status?: 'active' | 'revoked';
          enrolled_by: string;
          enrolled_at?: string;
          created_at?: string;
          updated_at?: string;
          revoked_by?: string | null;
          revoked_at?: string | null;
          revocation_reason?: string | null;
        };
        Update: {
          id?: string;
          admin_user_id?: string;
          telegram_user_id?: number;
          telegram_username?: string | null;
          status?: 'active' | 'revoked';
          enrolled_by?: string;
          enrolled_at?: string;
          created_at?: string;
          updated_at?: string;
          revoked_by?: string | null;
          revoked_at?: string | null;
          revocation_reason?: string | null;
        };
        Relationships: [];
      };
      admin_telegram_enrollment_challenges: {
        Row: DbAdminTelegramEnrollmentChallenge;
        Insert: {
          id?: string;
          admin_user_id: string;
          challenge_token_hash: string;
          created_by: string;
          expires_at: string;
          claimed_at?: string | null;
          claimed_by_telegram_user_id?: number | null;
          status?: 'pending' | 'claimed' | 'expired' | 'revoked';
          created_at?: string;
        };
        Update: {
          id?: string;
          admin_user_id?: string;
          challenge_token_hash?: string;
          created_by?: string;
          expires_at?: string;
          claimed_at?: string | null;
          claimed_by_telegram_user_id?: number | null;
          status?: 'pending' | 'claimed' | 'expired' | 'revoked';
          created_at?: string;
        };
        Relationships: [];
      };
      telegram_outbox: {
        Row: DbTelegramOutbox;
        Insert: {
          id?: string;
          idempotency_key: string;
          update_id?: string | null;
          chat_id: number;
          ticket_id?: string | null;
          action_type: string;
          payload: Json;
          status?: TelegramOutboxStatus;
          attempt_count?: number;
          max_attempts?: number;
          last_error?: string | null;
          next_attempt_at?: string;
          delivery_fencing_token?: string | null;
          lease_expires_at?: string | null;
          created_at?: string;
          delivered_at?: string | null;
        };
        Update: {
          id?: string;
          idempotency_key?: string;
          update_id?: string | null;
          chat_id?: number;
          ticket_id?: string | null;
          action_type?: string;
          payload?: Json;
          status?: TelegramOutboxStatus;
          attempt_count?: number;
          max_attempts?: number;
          last_error?: string | null;
          next_attempt_at?: string;
          delivery_fencing_token?: string | null;
          lease_expires_at?: string | null;
          created_at?: string;
          delivered_at?: string | null;
        };
        Relationships: [];
      };
      support_conversations: {
        Row: DbSupportConversation;
        Insert: {
          id?: string;
          ticket_id: string;
          channel: 'web' | 'widget' | 'telegram';
          session_id?: string | null;
          telegram_chat_id?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          ticket_id?: string;
          channel?: 'web' | 'widget' | 'telegram';
          session_id?: string | null;
          telegram_chat_id?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      support_chat_messages: {
        Row: DbSupportChatMessage;
        Insert: {
          id?: string;
          conversation_id: string;
          sender_role: 'customer' | 'agent' | 'system' | 'ai';
          sender_channel: 'web' | 'widget' | 'telegram';
          message_text: string;
          source_identifier?: string | null;
          metadata?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          conversation_id?: string;
          sender_role?: 'customer' | 'agent' | 'system' | 'ai';
          sender_channel?: 'web' | 'widget' | 'telegram';
          message_text?: string;
          source_identifier?: string | null;
          metadata?: Json | null;
          created_at?: string;
        };
        Relationships: [];
      };
      consumed_payment_evidence: {
        Row: DbConsumedPaymentEvidence;
        Insert: {
          id?: string;
          order_id: string;
          chain_id: number;
          token_contract: string;
          tx_hash: string;
          log_index: number;
          payer_address: string;
          recipient_address: string;
          amount_atomic: number | string;
          block_number: number;
          block_hash: string;
          block_timestamp: string;
          confirmation_depth: number;
          consumed_at?: string;
          verifier_metadata?: Json | null;
        };
        Update: {
          id?: string;
          order_id?: string;
          chain_id?: number;
          token_contract?: string;
          tx_hash?: string;
          log_index?: number;
          payer_address?: string;
          recipient_address?: string;
          amount_atomic?: number | string;
          block_number?: number;
          block_hash?: string;
          block_timestamp?: string;
          confirmation_depth?: number;
          consumed_at?: string;
          verifier_metadata?: Json | null;
        };
        Relationships: [];
      };
      provisional_payment_observations: {
        Row: DbProvisionalPaymentObservation;
        Insert: {
          id?: string;
          order_id: string;
          chain_id: number;
          token_contract: string;
          tx_hash: string;
          log_index: number;
          from_address: string;
          to_address: string;
          amount_atomic: number | string;
          block_number: number;
          block_hash: string;
          block_timestamp: string;
          confirmations?: number;
          status?: ProvisionalObservationStatus;
          created_at?: string;
          updated_at?: string;
          expires_at: string;
          rejection_reason?: string | null;
        };
        Update: {
          id?: string;
          order_id?: string;
          chain_id?: number;
          token_contract?: string;
          tx_hash?: string;
          log_index?: number;
          from_address?: string;
          to_address?: string;
          amount_atomic?: number | string;
          block_number?: number;
          block_hash?: string;
          block_timestamp?: string;
          confirmations?: number;
          status?: ProvisionalObservationStatus;
          created_at?: string;
          updated_at?: string;
          expires_at?: string;
          rejection_reason?: string | null;
        };
        Relationships: [];
      };
      provisional_observation_history: {
        Row: DbProvisionalObservationHistory;
        Insert: {
          id?: string;
          observation_id: string;
          event_type: string;
          prior_block_number?: number | null;
          prior_block_hash?: string | null;
          prior_block_timestamp?: string | null;
          prior_status?: string | null;
          new_block_number: number;
          new_block_hash: string;
          new_block_timestamp: string;
          new_status: string;
          observed_confirmations: number;
          metadata?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          observation_id?: string;
          event_type?: string;
          prior_block_number?: number | null;
          prior_block_hash?: string | null;
          prior_block_timestamp?: string | null;
          prior_status?: string | null;
          new_block_number?: number;
          new_block_hash?: string;
          new_block_timestamp?: string;
          new_status?: string;
          observed_confirmations?: number;
          metadata?: Json | null;
          created_at?: string;
        };
        Relationships: [];
      };
      payment_accounting_adjustments: {
        Row: DbPaymentAccountingAdjustment;
        Insert: {
          id?: string;
          order_id: string;
          evidence_id: string;
          adjustment_type: PaymentAdjustmentType;
          amount_atomic: number | string;
          reason?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          order_id?: string;
          evidence_id?: string;
          adjustment_type?: PaymentAdjustmentType;
          amount_atomic?: number | string;
          reason?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      rate_limits: {
        Row: DbRateLimit;
        Insert: {
          key: string;
          count?: number;
          window_start?: string;
        };
        Update: {
          key?: string;
          count?: number;
          window_start?: string;
        };
        Relationships: [];
      };
      account_login_attempts: {
        Row: DbAccountLoginAttempt;
        Insert: {
          email: string;
          failed_attempts?: number;
          last_failed_at?: string | null;
          is_locked?: boolean;
          locked_at?: string | null;
          locked_reason?: string | null;
          unlocked_at?: string | null;
          unlocked_by?: string | null;
          last_ip?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          email?: string;
          failed_attempts?: number;
          last_failed_at?: string | null;
          is_locked?: boolean;
          locked_at?: string | null;
          locked_reason?: string | null;
          unlocked_at?: string | null;
          unlocked_by?: string | null;
          last_ip?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      admin_ip_access_create_rule: {
        Args: {
          p_admin_user_id: string;
          p_rule_type: string;
          p_network_cidr: string;
          p_address_family: number;
          p_prefix_length: number;
          p_reason: string;
          p_expires_at?: string | null;
        };
        Returns: Json;
      };
      admin_ip_access_revoke_rule: {
        Args: {
          p_admin_user_id: string;
          p_rule_id: string;
          p_reason: string;
        };
        Returns: Json;
      };
      admin_update_tool_access_atomic: {
        Args: {
          p_tool_id: string;
          p_access_mode: string;
          p_admin_user_id: string;
          p_description?: string | null;
        };
        Returns: Json;
      };
      confirm_payment_order: {
        Args: {
          p_order_id: string;
          p_bybit_deposit_id: string;
          p_tx_id: string;
          p_block_hash?: string | null;
          p_confirmations?: number | null;
          p_received_amount?: number | string | null;
        };
        Returns: Json;
      };
      redeem_zero_cost_coupon_atomic: {
        Args: {
          p_user_id: string;
          p_coupon_id: string;
          p_order_id: string;
          p_plan_id?: string;
        };
        Returns: Json;
      };
      admin_delete_coupon_atomic: {
        Args: {
          p_admin_user_id: string;
          p_coupon_id: string;
          p_reason?: string | null;
        };
        Returns: {
          success: boolean;
          deleted_code: string | null;
          error_message: string | null;
          error_code: string | null;
        }[];
      };
      admin_approve_payment_atomic: {
        Args: {
          p_payment_id: string;
          p_admin_user_id: string;
          p_tx_id?: string | null;
          p_bybit_deposit_id?: string | null;
          p_review_notes?: string | null;
        };
        Returns: {
          success: boolean;
          payment_id?: string;
          status?: string;
          confirmed_at?: string;
          user_id?: string;
          plan?: string;
          subscription_expires_at?: string | null;
          already_confirmed?: boolean;
          message?: string;
          error?: string;
          code?: string;
        };
      };
      create_payment_order_atomic: {
        Args: {
          p_user_id: string;
          p_order_id: string;
          p_plan_id: string;
          p_duration_days: number;
          p_base_amount_usd: number;
          p_original_amount_usd: number;
          p_discount_amount_usdt: number;
          p_final_amount_usdt: number;
          p_coupon_id?: string | null;
          p_coupon_code?: string | null;
          p_discount_type?: string | null;
          p_currency: string;
          p_network: string;
          p_destination_address: string;
          p_expires_at: string;
          p_preferred_amount?: number | null;
        };
        Returns: Json;
      };
      create_admin_telegram_enrollment_challenge: {
        Args: {
          p_creator_admin_id: string;
          p_target_admin_id: string;
          p_challenge_token_hash: string;
          p_expires_in_minutes?: number;
        };
        Returns: Json;
      };
      complete_admin_telegram_enrollment: {
        Args: {
          p_challenge_token_hash: string;
          p_telegram_user_id: number;
          p_telegram_username?: string | null;
        };
        Returns: Json;
      };
      claim_telegram_update_atomic: {
        Args: {
          p_update_id: string;
          p_lease_seconds?: number;
        };
        Returns: Json;
      };
      execute_telegram_admin_action_atomic: {
        Args: {
          p_update_id: string;
          p_processing_fencing_token: string;
          p_ticket_id: string;
          p_new_status: string;
          p_reply_text?: string | null;
          p_admin_user_id: string;
          p_admin_telegram_user_id: number;
          p_customer_chat_id: number;
        };
        Returns: Json;
      };
      revoke_admin_telegram_identity: {
        Args: {
          p_revoking_admin_id: string;
          p_telegram_user_id: number;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      reinstate_admin_telegram_identity: {
        Args: {
          p_authorizing_admin_id: string;
          p_telegram_user_id: number;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      lease_telegram_outbox_batch: {
        Args: {
          p_batch_size?: number;
          p_lease_seconds?: number;
        };
        Returns: {
          id: string;
          chat_id: number;
          action_type: string;
          payload: Json;
          delivery_fencing_token: string;
        }[];
      };
      finalize_telegram_outbox_delivery: {
        Args: {
          p_outbox_id: string;
          p_delivery_token: string;
          p_status: string;
          p_last_error?: string | null;
          p_retry_delay_seconds?: number;
        };
        Returns: Json;
      };
      confirm_polygon_usdt_payment_atomic: {
        Args: {
          p_order_id: string;
          p_chain_id: number;
          p_token_contract: string;
          p_tx_hash: string;
          p_log_index: number;
          p_payer_address: string;
          p_recipient_address: string;
          p_amount_atomic: number | string;
          p_block_number: number;
          p_block_hash: string;
          p_block_timestamp: string;
          p_confirmation_depth: number;
          p_verifier_metadata?: Json | null;
        };
        Returns: Json;
      };
      record_provisional_payment_observation: {
        Args: {
          p_order_id: string;
          p_chain_id: number;
          p_token_contract: string;
          p_tx_hash: string;
          p_log_index: number;
          p_from_address: string;
          p_to_address: string;
          p_amount_atomic: number | string;
          p_block_number: number;
          p_block_hash: string;
          p_block_timestamp: string;
          p_confirmations: number;
        };
        Returns: Json;
      };
      reconcile_and_expire_payments: {
        Args: Record<string, never>;
        Returns: Json;
      };
      check_rate_limit: {
        Args: {
          p_key: string;
          p_max_requests: number;
          p_window_seconds: number;
        };
        Returns: boolean;
      };
      admin_unlock_account: {
        Args: {
          p_email: string;
          p_admin_user_id: string;
          p_reason?: string | null;
        };
        Returns: boolean;
      };
      record_failed_login_attempt: {
        Args: {
          p_email: string;
          p_ip: string;
          p_max_attempts: number;
        };
        Returns: {
          email: string;
          failed_attempts: number;
          is_locked: boolean;
          locked_at: string | null;
          locked_reason: string | null;
        }[];
      };
      record_successful_login: {
        Args: {
          p_email: string;
        };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
