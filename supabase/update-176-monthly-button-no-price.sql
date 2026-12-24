-- update-176: the /pr "monthly plans" button shows no price again.
-- Cause: the admin Settings tick box "Show the lowest price on the button" was ticked by default (code said "unless false"),
-- while the public page shows the price only when it is exactly true. Saving the Settings card (10:21) therefore turned the price on.
-- Fix: the tick box now starts unticked unless the saved value is true (js/admin-pr.js), and the live value is set back to false here.
update public.site_settings
   set value = jsonb_set(value, '{btn_price}', 'false'::jsonb), updated_at = now()
 where key = 'pr_subs' and value -> 'btn_price' = 'true'::jsonb;
