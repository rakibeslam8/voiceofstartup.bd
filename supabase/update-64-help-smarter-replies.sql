-- update-64: smarter help-chat replies
--  * understands the visitor's own words better (word stems, English typed in Latin letters gets an English answer)
--  * reads the previous message of the same chat when the new one is short ("still not working")
--  * keeps answering after a chat was passed to the team (before, it went silent)
--  * when nothing matches, suggests the 3 closest answers AND tells the team (nothing is lost)

create or replace function public._help_rank(p_low text, p_page text)
returns table(faq_id uuid, score int, kwscore int)
language plpgsql stable security definer set search_path = public as $fn$
declare f public.help_faq; k text; sc int; ov int; toks text[]; tk text; stem text; hay text;
begin
  toks := array(select distinct t from unnest(regexp_split_to_array(regexp_replace(p_low, '[^a-z0-9ঀ-৿]+', ' ', 'g'), '\s+')) as t
    where char_length(t) >= 4 and t !~ '^(where|there|what|when|which|this|that|have|with|from|your|about|please|would|could|should|they|them|will|does|want|need|help|know|like|just|tell|here|also|some|these|those|been|were|into|than|then|very|much|many|more|most|other|using|used|still|cant|dont|doesnt|cannot|really|always|never|every|anything|something)$');
  for f in select * from public.help_faq h where h.active and (cardinality(h.pages) = 0 or p_page = any (h.pages)) loop
    sc := 0;
    foreach k in array f.kw loop
      if k <> '' and position(k in p_low) > 0 then sc := sc + case when char_length(k) >= 6 then 3 when char_length(k) >= 3 then 2 else 1 end; end if;
    end loop;
    if sc > 0 and cardinality(f.pages) > 0 then sc := sc + 1; end if;
    ov := 0; hay := lower(f.q_en) || ' ' || lower(array_to_string(f.kw, ' ')) || ' ' || lower(f.q_bn);
    foreach tk in array toks loop
      stem := case when tk ~ '^[a-z]+$' then regexp_replace(tk, '(ing|ed|es|ly|s)$', '') else tk end;
      if char_length(stem) < 4 then stem := tk; end if;
      if position(stem in hay) > 0 then ov := ov + 1; end if;
    end loop;
    faq_id := f.id; kwscore := sc; score := sc + case when ov >= 2 then least(ov, 3) else 0 end;
    if score > 0 then return next; end if;
  end loop;
end $fn$;
revoke all on function public._help_rank(text, text) from public, anon, authenticated;

create or replace function public.help_ask(p_token text, p_page text, p_lang text, p_text text default null, p_faq uuid default null, p_human boolean default false, p_name text default null, p_contact text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare
  h text := public._help_hash(p_token); uid uuid := auth.uid();
  t public.help_threads; f public.help_faq; best public.help_faq; bid uuid; bs int; bk int;
  txt text; lg text; low text; nm text; ct text; reply text; esc boolean := false; human boolean := coalesce(p_human, false);
  convo boolean; was_unread boolean; since bigint; cneed boolean := false; mode text; prev text; lastb text;
  sugg jsonb := '[]'::jsonb; ack_en constant text := 'Got it ✓ I have added this to your request — our team will reply right here.';
  ack_bn constant text := 'বার্তাটি পেয়েছি ✓ আপনার অনুরোধের সাথে যুক্ত করে দিলাম — আমাদের টিম এই চ্যাটেই উত্তর দেবে।';
begin
  if not public.rl_hit('help_ask', 30, 600) then raise exception 'Too many messages — please wait a few minutes and try again' using errcode = '54000'; end if;
  if p_page is null or p_page not in ('competition', 'list-your-company', 'pr', 'contact') then raise exception 'Invalid page'; end if;
  txt := left(btrim(regexp_replace(coalesce(p_text, ''), '[\x01-\x08\x0B\x0C\x0E-\x1F]', '', 'g')), 1500);
  lg := case when txt ~ '[ঀ-৿]' then 'bn' when p_lang in ('bn', 'en') then p_lang else 'bn' end;
  -- typed in English letters: answer in English, unless it looks like Bangla typed in English letters (Banglish)
  if p_faq is null and txt <> '' and txt !~ '[ঀ-৿]' then
    low := lower(txt);
    if low ~ '\m(the|is|are|was|am|i|my|me|you|your|how|what|where|when|why|can|cannot|do|does|did|to|of|and|in|on|for|it|this|that|not|with|have|has|want|need|please|help|there)\M'
       or low !~ '\m(ami|amar|apni|apnar|ki|kivabe|kibhabe|kobe|kothay|kotha|na|hoy|hobe|hocche|hoyni|korbo|korte|chai|pari|parchi|parbo|nai|ase|achhe|ache|pathabo|dite|dibo|tk|taka|kemon|keno|jabe|jay|pelam|pailam|dekhte|bolun|lagbe)\M' then
      lg := 'en';
    end if;
  end if;
  nm := nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '[\x01-\x1F]', '', 'g')), 80), '');
  ct := nullif(regexp_replace(btrim(coalesce(p_contact, '')), '[\s-]', '', 'g'), '');
  if ct is not null then
    if ct ~* '^[^@\s]{1,64}@[^@\s]{1,120}\.[a-z]{2,}$' then ct := lower(ct);
    elsif ct ~ '^(\+?88)?01[3-9][0-9]{8}$' then ct := regexp_replace(ct, '^\+?88', '');
    else raise exception 'Enter a valid email or mobile number (01XXXXXXXXX)'; end if;
  end if;
  if p_faq is not null then
    select * into f from public.help_faq where id = p_faq and active;
    if not found then raise exception 'This question is no longer available'; end if;
    txt := case lg when 'bn' then f.q_bn else f.q_en end;
  end if;
  if txt = '' and human then txt := case lg when 'bn' then 'আমি টিমের সাথে কথা বলতে চাই।' else 'I would like to talk to the team.' end; end if;
  if txt = '' then raise exception 'Please write your message'; end if;

  select * into t from public.help_threads where token_hash = h;
  if not found then
    insert into public.help_threads (token_hash, user_id, page, lang, name, contact) values (h, uid, p_page, lg, nm, ct) returning * into t;
  else
    update public.help_threads set user_id = coalesce(user_id, uid), name = coalesce(nm, name), contact = coalesce(ct, contact), page = p_page, lang = lg where id = t.id returning * into t;
  end if;
  if t.status = 'spam' then return jsonb_build_object('status', 'spam', 'messages', '[]'::jsonb, 'contact_needed', false, 'suggest', '[]'::jsonb); end if;
  if (select count(*) from public.help_messages where thread_id = t.id and sender = 'user' and created_at > now() - interval '1 day') >= 60 then
    raise exception 'Too many messages today — please wait or write to us by email' using errcode = '54000'; end if;
  select coalesce(max(id), 0) into since from public.help_messages where thread_id = t.id;
  select m.body into lastb from public.help_messages m where m.thread_id = t.id and m.id = since;
  insert into public.help_messages (thread_id, sender, body, faq_id) values (t.id, 'user', txt, p_faq);
  low := lower(txt);
  was_unread := t.admin_unread;
  convo := t.status in ('needs_admin', 'answered') or (t.status = 'resolved' and exists (select 1 from public.help_messages where thread_id = t.id and sender = 'admin'));
  if not human and p_faq is null and low ~ '(admin|human|real person|a person|an agent|support team|talk to|speak to|call me|phone call|contact you|এডমিন|অ্যাডমিন|এ্যাডমিন|মানুষ|কথা বলতে|কথা বলব|কল করুন|কল দিন|ফোন করুন|যোগাযোগ করতে)' then human := true; end if;

  if p_faq is not null then mode := 'faq';
  elsif human then mode := 'human';
  elsif convo and low ~ '^(thanks|thank you|thx|ty|ধন্যবাদ|শুকরিয়া|ধন্যবাদ।)[ !.।]*$' then mode := 'quiet';
  elsif not convo and low ~ '^(hi|hello|hey|hlw|salam|assalamu alaikum|assalamualaikum|সালাম|আসসালামু আলাইকুম|হ্যালো|হাই|হেলো)[ !.।]*$' then mode := 'hello';
  elsif not convo and low ~ '^(thanks|thank you|thx|ty|ok thanks|ধন্যবাদ|শুকরিয়া)[ !.।]*$' then mode := 'thanks';
  else
    select r.faq_id, r.score, r.kwscore into bid, bs, bk from public._help_rank(low, p_page) r where r.kwscore >= 2 order by r.score desc, r.kwscore desc limit 1;
    if bid is null and char_length(txt) <= 80 then
      select m.body into prev from public.help_messages m
        where m.thread_id = t.id and m.sender = 'user' and m.faq_id is null and m.id <= since and m.created_at > now() - interval '15 minutes'
        order by m.id desc limit 1;
      if prev is not null then
        select r.faq_id, r.score, r.kwscore into bid, bs, bk from public._help_rank(lower(prev) || ' ' || low, p_page) r where r.kwscore >= 2 order by r.score desc, r.kwscore desc limit 1;
      end if;
    end if;
    if bid is not null then mode := 'match'; select * into best from public.help_faq where id = bid;
    else mode := case when convo then 'convo' else 'nomatch' end; end if;
  end if;

  if mode in ('nomatch', 'convo', 'hello') then
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'q', x.q) order by x.ord), '[]'::jsonb) into sugg from (
      select f2.id, case lg when 'bn' then f2.q_bn else f2.q_en end as q,
             row_number() over (order by coalesce(rk.score, 0) desc, (case when cardinality(f2.pages) > 0 then 0 else 1 end), f2.sort) as ord
      from public.help_faq f2
      left join public._help_rank(lower(coalesce(prev || ' ', '') || low), p_page) rk on rk.faq_id = f2.id
      where f2.active and (cardinality(f2.pages) = 0 or p_page = any (f2.pages)) and (rk.faq_id is not null or f2.show_chip)
      order by coalesce(rk.score, 0) desc, (case when cardinality(f2.pages) > 0 then 0 else 1 end), f2.sort limit 3) x;
  end if;

  if mode = 'faq' then
    reply := case lg when 'bn' then f.a_bn else f.a_en end; best := f;
    update public.help_faq set hits = hits + 1 where id = f.id;
  elsif mode = 'match' then
    reply := case lg when 'bn' then best.a_bn else best.a_en end;
    update public.help_faq set hits = hits + 1 where id = best.id;
  elsif mode = 'hello' then
    reply := case lg when 'bn' then 'আসসালামু আলাইকুম! 😊 আমি VOSB সহায়ক। আপনার কী সাহায্য লাগবে? নিচের প্রশ্নগুলো থেকে বেছে নিন বা নিজের কথা লিখুন।' else 'Hello! 😊 I am the VOSB helper. How can I help you? Pick a question below or just write your own.' end;
  elsif mode = 'thanks' then
    reply := case lg when 'bn' then 'আপনাকেও ধন্যবাদ! 😊 আর কিছু লাগলে লিখুন।' else 'You are welcome! 😊 Write again if you need anything else.' end;
  elsif mode in ('human', 'nomatch') then
    esc := true; cneed := t.user_id is null and uid is null and coalesce(ct, t.contact) is null;
    if mode = 'human' then
      reply := case lg when 'bn' then 'ধন্যবাদ! আমি VOSB টিমকে জানিয়ে দিয়েছি — তারা যত দ্রুত সম্ভব এই চ্যাটেই উত্তর দেবেন। 🙏' else 'Thank you! I have told the VOSB team — they will reply right here as soon as they can. 🙏' end;
    else
      reply := case lg when 'bn' then 'আপনার বার্তা পেয়েছি। হুবহু মিলে যাওয়া উত্তর আমার কাছে নেই — নিচের কাছাকাছি প্রশ্নগুলোর কোনোটি কাজে লাগলে চাপ দিন। বিষয়টি আমি VOSB টিমকেও জানিয়ে রাখলাম; তারা এই চ্যাটেই উত্তর দেবেন। 🙏' else 'Thanks for your message. I do not have an exact answer, but one of the closest questions below may help — just tap it. I have also told the VOSB team, and they will reply right here. 🙏' end;
    end if;
    if cneed then reply := reply || case lg when 'bn' then E'\n\nপেজ ছেড়ে গেলে আপনার ইমেইল বা মোবাইল নম্বর নিচে দিয়ে যান, যাতে আমরা যোগাযোগ করতে পারি।' else E'\n\nIf you leave this page, please add your email or mobile number below so we can reach you.' end; end if;
  elsif mode = 'convo' then
    esc := true;
    if coalesce(lastb, '') not in (ack_en, ack_bn) then reply := case lg when 'bn' then ack_bn else ack_en end; else sugg := '[]'::jsonb; end if;
  end if;

  if reply is not null then insert into public.help_messages (thread_id, sender, body, faq_id) values (t.id, 'bot', reply, case when best.id is not null and mode in ('faq', 'match') then best.id end); end if;
  update public.help_threads set last_msg_at = now(), lang = lg,
    msg_count = msg_count + 1 + (case when reply is not null then 1 else 0 end),
    topic = coalesce(case when mode in ('faq', 'match') then left(best.topic, 40) end, topic, case when esc then 'other' end),
    status = case when esc then 'needs_admin' when status = 'resolved' and not convo then 'bot' else status end,
    resolved_at = case when esc or (status = 'resolved' and not convo) then null else resolved_at end,
    admin_unread = case when esc then true else admin_unread end
    where id = t.id returning * into t;
  if esc and not was_unread then
    perform public._notify(null, true, 'help_new', 'Help request (' || p_page || ')', 'সাহায্যের অনুরোধ (' || p_page || ')', left(txt, 140), left(txt, 140), '/admin#/help', jsonb_build_object('thread', t.id));
  end if;
  return jsonb_build_object('status', t.status, 'contact_needed', cneed, 'suggest', sugg,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'at', m.created_at) order by m.id) from public.help_messages m where m.thread_id = t.id and m.id > since), '[]'::jsonb));
end $fn$;
