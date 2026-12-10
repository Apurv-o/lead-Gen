-- ============================================================================
-- AURVON LEAD ENGINE - Migration 0003: Update Default Gemini Model
-- ============================================================================

alter table public.user_settings
  alter column gemini_model set default 'gemini-3.8-flash';

update public.user_settings
  set gemini_model = 'gemini-3.8-flash'
  where gemini_model in (
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.5-pro',
    'gemini-2.0-flash',
    'gemini-2.0-flash-exp',
    'gemini-2.0-flash-lite',
    'gemini-1.5-flash',
    'gemini-1.5-pro'
  );
