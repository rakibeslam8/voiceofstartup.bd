-- update-230: the weekly encrypted backup now also covers the newer tables (invoices, e-paper, custom plans, mail lists, chat, logs ...).
-- Adds names to the whitelist inside public._backup_table (same function, same grants). Also add them to TABLES in
-- supabase/functions/backup-export/index.ts. NOT backed up on purpose: rate_limits (temporary), backup_config (key setup), mail_health, the old posts_*_backup copies.
do $$
declare d text; nd text;
  extra text := $x$'invoices','pr_custom_plans','pr_work','epaper_editions','epaper_layouts','epaper_summaries','epaper_summaries_en','chat_threads','chat_messages','help_mail_outbox','mail_suppressions','mail_broadcasts','mail_drafts','mail_lists','mail_list_emails','mail_overrides','member_nudges','admin_trash_bin','newsletter_samples','cover_library','cover_crop_log','post_tr_state','topic_retopic_log','img_shrink_log','img_remap_todo','img_restore_map','subscriber_cleanup_log'$x$;
begin
  d := pg_get_functiondef('public._backup_table(text,integer,integer)'::regprocedure);
  nd := replace(d, '''help_faq'']', '''help_faq'',' || extra || ']');
  if nd = d then raise exception 'whitelist marker not found'; end if;
  execute nd;
end $$;
