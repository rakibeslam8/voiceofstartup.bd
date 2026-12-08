-- update-66: the Help desk chat answers like a person
--  * greetings, salam, how are you, thanks, ok, bye, sorry, praise, yes/no, "are you a robot" are recognised BEFORE any FAQ matching
--    (also inside an existing chat) and answered with varied, natural wording
--  * tells the visitor that a real person will reply and it can take a few minutes; mentions the e-mail copy (address is masked)
--  * returns 'mail' (masked e-mail address that replies will be sent to, or null) so the widget can adapt its contact box
create or replace function public._help_pick(p text[])
returns text language sql volatile set search_path = public as $$
  select p[1 + floor(random() * cardinality(p))::int]
$$;
revoke all on function public._help_pick(text[]) from public, anon, authenticated;

create or replace function public.help_ask(p_token text, p_page text, p_lang text, p_text text default null, p_faq uuid default null, p_human boolean default false, p_name text default null, p_contact text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  h text := public._help_hash(p_token); uid uuid := auth.uid();
  t public.help_threads; f public.help_faq; best public.help_faq; bid uuid; bs int; bk int;
  txt text; lg text; low text; nm text; ct text; reply text; esc boolean := false; human boolean := coalesce(p_human, false);
  convo boolean; was_unread boolean; since bigint; cneed boolean := false; mode text; prev text; lastb text;
  sugg jsonb := '[]'::jsonb; waiting boolean := false;
  n text; core text; greeted boolean := false; gw_en text; gw_bn text; nmx text := ''; mt text; mm text; mnote text := ''; wnote text := '';
  g constant text := $q$(h+i+|he+l+o+|he+y+|hlw|hallo|hi there|hey there|hello there|salam|salaam|assalamu ?alaikum|assalamu ?alaykum|assalamualaikum|assalamualaykum|as ?salamu ?alaikum|walaikum ?(as)?salam|walaikum assalam|good (morning|afternoon|evening)|gm|namaste|nomoskar|নমস্কার|সালাম|আসসালামু ?আলাইকুম|আসসালামুআলাইকুম|ওয়ালাইকুম ?(আস)?সালাম|হ্যালো|হ্যালো|হাই|হেলো|সুপ্রভাত|শুভ ?(সকাল|সন্ধ্যা|অপরাহ্ন|বিকাল))$q$;
  a constant text := $q$( (sir|bhai|vai|bro|apu|apa|madam|team|vosb|there|all|everyone|admin|support|ভাই|ভাইয়া|আপু|আপা|স্যার|ম্যাডাম|টিম|সবাই|এডমিন|অ্যাডমিন))*$q$;
  ack_prefix constant text[] := array['Got it ✓%', 'বার্তাটি পেয়েছি ✓%', 'Thanks — I have added that%', 'Noted ✓ The team%', 'ধন্যবাদ — বার্তাটি টিমকে%', 'ঠিক আছে ✓ টিম এটিও%'];
begin
  if not public.rl_hit('help_ask', 30, 600) then raise exception 'Too many messages — please wait a few minutes and try again' using errcode = '54000'; end if;
  if p_page is null or p_page not in ('competition', 'list-your-company', 'pr', 'contact') then raise exception 'Invalid page'; end if;
  txt := left(btrim(regexp_replace(coalesce(p_text, ''), '[\x01-\x08\x0B\x0C\x0E-\x1F]', '', 'g')), 1500);
  lg := case when txt ~ '[ঀ-৿]' then 'bn' when p_lang in ('bn', 'en') then p_lang else 'bn' end;
  -- typed in English letters: answer in English, unless it looks like Bangla typed in English letters (Banglish)
  if p_faq is null and txt <> '' and txt !~ '[ঀ-৿]' then
    low := lower(txt);
    if low ~ '\m(the|is|are|was|am|i|my|me|you|your|how|what|where|when|why|can|cannot|do|does|did|to|of|and|in|on|for|it|this|that|not|with|have|has|want|need|please|help|there)\M'
       or low !~ '\m(ami|amar|apni|apnar|ki|kivabe|kibhabe|kobe|kothay|kotha|na|hoy|hobe|hocche|hoyni|korbo|korte|chai|pari|parchi|parbo|nai|ase|achhe|ache|pathabo|dite|dibo|tk|taka|kemon|keno|jabe|jay|pelam|pailam|dekhte|bolun|lagbe|acho|achen|asen|khobor|obostha|thik|acha|accha|achha|kichu|kisu)\M' then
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
  if t.status = 'spam' then return jsonb_build_object('status', 'spam', 'messages', '[]'::jsonb, 'contact_needed', false, 'suggest', '[]'::jsonb, 'mail', null); end if;
  if (select count(*) from public.help_messages where thread_id = t.id and sender = 'user' and created_at > now() - interval '1 day') >= 60 then
    raise exception 'Too many messages today — please wait or write to us by email' using errcode = '54000'; end if;
  select coalesce(max(id), 0) into since from public.help_messages where thread_id = t.id;
  select m.body into lastb from public.help_messages m where m.thread_id = t.id and m.id = since;
  insert into public.help_messages (thread_id, sender, body, faq_id) values (t.id, 'user', txt, p_faq);
  low := lower(txt);
  was_unread := t.admin_unread;
  waiting := t.status = 'needs_admin';
  convo := t.status in ('needs_admin', 'answered') or (t.status = 'resolved' and exists (select 1 from public.help_messages where thread_id = t.id and sender = 'admin'));
  if not human and p_faq is null and low ~ '(admin|human|real person|a person|an agent|support team|talk to|speak to|call me|phone call|contact you|এডমিন|অ্যাডমিন|এ্যাডমিন|মানুষ|কথা বলতে|কথা বলব|কল করুন|কল দিন|ফোন করুন|যোগাযোগ করতে)'
     and low !~ 'are you (a )?(human|bot|robot|real)' and low !~ 'আপনি কি (মানুষ|রোবট)' then human := true; end if;

  -- who gets the e-mail copy of the team's replies (masked for display)
  mt := public._help_mail_target(t.id);
  mm := case when mt is null then null else regexp_replace(mt, '^(.{1,2})[^@]*(@.*)$', '\1***\2') end;
  mnote := case when mm is null then '' when lg = 'bn' then ' উত্তর ' || mm || ' ঠিকানায় ই-মেইলেও পাঠিয়ে দেওয়া হবে।' else ' We will also e-mail the reply to ' || mm || '.' end;
  wnote := case when lg = 'bn' then ' একজন আসল মানুষ এই চ্যাটেই উত্তর দেবেন — একটু সময় লাগতে পারে, কয়েক মিনিট পর আবার দেখুন।' else ' A real person will reply right here — it can take a little time, so please check back in a few minutes.' end;
  nmx := case when coalesce(nm, t.name, '') <> '' then ' ' || left(split_part(btrim(coalesce(nm, t.name)), ' ', 1), 20) else '' end;

  -- small talk: normalise and recognise before any FAQ matching
  mode := null;
  if p_faq is null and not human then
    n := lower(txt);
    n := regexp_replace(replace(replace(n, '''', ''), '’', ''), '[^a-z0-9ঀ-৿ ]+', ' ', 'g');
    n := btrim(regexp_replace(regexp_replace(n, '(.)\1{2,}', '\1\1', 'g'), '\s+', ' ', 'g'));
    core := n;
    if n = '' then
      mode := case when txt ~ '[?？]' then 'vague' else 'ack' end;
    elsif n ~ ('^' || g || a || '$') then
      greeted := true; core := '';
      mode := case when n ~ '(sal+am|alaikum|alaykum|সালাম|আলাইকুম)' and n !~ '(walaikum|ওয়ালাইকুম)' then 'salam' else 'greet' end;
    elsif n ~ ('^' || g || a || ' .+$') then
      greeted := true; core := regexp_replace(n, '^' || g || a || ' ', '');
    end if;
    if mode is null and core <> '' then
      if core ~ $q$^(how are you|how are u|how r u|how r you|how are you doing|how is it going|hows it going|how do you do|how have you been|whats up|what is up|wassup|sup|kemon acho|kemon achen|kemon asen|kemon aco|apni kemon achen|tumi kemon acho|কেমন আছেন|কেমন আছো|কেমন আছ|আপনি কেমন আছেন|তুমি কেমন আছো|কি খবর|কী খবর|ki khobor|ki obostha)( (today|there|sir|bhai|vai|ভাই|স্যার|আপনি|তুমি))*$$q$ then mode := 'howru';
      elsif core ~ $q$^((ok|okay|okk|alright|great|got it|fine|cool|nice|good|sure|acha|accha|achha|thik ase|thik achhe|thik ache|ঠিক আছে|ঠিকাছে|আচ্ছা|বুঝেছি|ওকে|জি) )*(thanks+|thank you|thankyou|thank u|thanku|thx|tnx|tysm|ty|many thanks|ধন্যবাদ|অনেক ধন্যবাদ|শুকরিয়া|থ্যাঙ্ক ইউ|থ্যাংকস|থ্যাংক ইউ)( (a lot|so much|very much|a ton|again|bhai|vai|sir|team|ok|okay|got it|ভাই|স্যার|আপনাকে|অনেক|টিম))*( for (your|the|ur) (help|info|information|reply|response|answer|support|quick reply|quick response))?$$q$ then mode := 'thanks';
      elsif core ~ $q$^((ok|okay|alright|thanks|thank you|acha|accha|ঠিক আছে|আচ্ছা|ওকে) )*(bye|bye bye|goodbye|good bye|see you|see ya|take care|good night|gn|allah hafez|khoda hafez|খোদা হাফেজ|আল্লাহ হাফেজ|শুভ রাত্রি|আসি|পরে কথা হবে|talk later|ttyl)( (bhai|vai|sir|team|for now|later|ভাই|স্যার))*$$q$ then mode := 'bye';
      elsif core ~ $q$^(no|nope|nah|nothing|nothing else|no more|no thanks|no thank you|thats all|that is all|thats it|all good|im good|i am good|all done|done|i am done|na|না|না ধন্যবাদ|নাহ|আর কিছু না|আর কিছু নেই|আর কিছু লাগবে না|ar kichu na|ar kichu lagbe na|ar kisu na|enough|ব্যস)( (thanks|thank you|bhai|vai|sir|ভাই|স্যার|ধন্যবাদ))*$$q$ then mode := 'done';
      elsif core ~ $q$^(yes|yeah|yep|yup|ya|yea|y|haan|han|hya|ji|জি|হ্যাঁ|হ্যা|হাঁ|হুম|হুঁ|please|yes please|sure|sure thing)$$q$ then mode := 'yes';
      elsif core ~ $q$^(ok|okay|okk|o+k+|k|kk|alright|all right|got it|understood|i see|i understand|fine|cool|noted|right|hm+|ok sure|ok got it|ok fine|ok great|ok cool|ok then|acha|accha|achha|thik ase|thik achhe|thik ache|ঠিক আছে|ঠিকাছে|আচ্ছা|বুঝেছি|বুঝলাম|ওকে|ওকে ঠিক আছে|ঠিক আছে ওকে)( (ok|okay|bhai|vai|sir|then|ভাই|স্যার|দাদা))*$$q$ then mode := 'ack';
      elsif core ~ $q$^(nice|great|good|awesome|wonderful|perfect|excellent|amazing|good job|great job|well done|very good|very nice|helpful|that helps|that was helpful|this is helpful|thats helpful|good answer|great answer|দারুণ|দারুন|চমৎকার|খুব ভালো|অসাধারণ|সুন্দর|ভালো|বেশ ভালো)( (bhai|vai|sir|team|answer|job|ভাই|স্যার))*$$q$ then mode := 'praise';
      elsif core ~ $q$^(sorry|my bad|so sorry|sorry bhai|sorry sir|apologies|দুঃখিত|সরি|মাফ করবেন)( .{0,15})?$$q$ then mode := 'sorry';
      elsif core ~ $q$^((hey|hi|hello|so|well|um|umm) )?(are you (a )?(bot|robot|human|real|real person|ai|machine|automated|a real person)|you (a )?(bot|robot)|is this (a )?(bot|robot|human|real|real person|automated)|who are you|who is this|who am i (talking|chatting) (to|with)|tumi ki (robot|bot|manush)|apni ki (robot|bot|manush)|আপনি কি (রোবট|বট|মানুষ|এআই|এআই বট)|তুমি কি (রোবট|বট|মানুষ)|আপনি কে|তুমি কে)( (really|actually|or human|or a human|or a real person|or real|bhai|vai|ভাই))*$$q$ then mode := 'robot';
      end if;
    end if;
  end if;

  if mode is null then
    if p_faq is not null then mode := 'faq';
    elsif human then mode := 'human';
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
  end if;

  if mode in ('nomatch', 'convo', 'greet', 'salam', 'howru', 'yes', 'robot', 'vague') then
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'q', x.q) order by x.ord), '[]'::jsonb) into sugg from (
      select f2.id, case lg when 'bn' then f2.q_bn else f2.q_en end as q,
             row_number() over (order by coalesce(rk.score, 0) desc, (case when cardinality(f2.pages) > 0 then 0 else 1 end), f2.sort) as ord
      from public.help_faq f2
      left join public._help_rank(lower(coalesce(prev || ' ', '') || low), p_page) rk on rk.faq_id = f2.id
      where f2.active and (cardinality(f2.pages) = 0 or p_page = any (f2.pages)) and (rk.faq_id is not null or f2.show_chip)
      order by coalesce(rk.score, 0) desc, (case when cardinality(f2.pages) > 0 then 0 else 1 end), f2.sort limit 3) x;
  end if;

  gw_en := case when n ~ 'good morning|^gm|সুপ্রভাত|শুভ ?সকাল' then 'Good morning' when n ~ 'good afternoon|শুভ ?(অপরাহ্ন|বিকাল)' then 'Good afternoon' when n ~ 'good evening|শুভ ?সন্ধ্যা' then 'Good evening' else 'Hello' end;
  gw_bn := case when n ~ 'good morning|^gm|সুপ্রভাত|শুভ ?সকাল' then 'সুপ্রভাত' when n ~ 'good afternoon|শুভ ?(অপরাহ্ন|বিকাল)' then 'শুভ অপরাহ্ন' when n ~ 'good evening|শুভ ?সন্ধ্যা' then 'শুভ সন্ধ্যা' else 'হ্যালো' end;

  if mode = 'faq' then
    reply := case lg when 'bn' then f.a_bn else f.a_en end; best := f;
    update public.help_faq set hits = hits + 1 where id = f.id;
  elsif mode = 'match' then
    reply := case lg when 'bn' then best.a_bn else best.a_en end;
    update public.help_faq set hits = hits + 1 where id = best.id;
  elsif mode = 'salam' then
    reply := case lg when 'bn' then public._help_pick(array['ওয়ালাইকুম আসসালাম' || nmx || '! 😊 বলুন, কীভাবে সাহায্য করতে পারি?', 'ওয়ালাইকুম আসসালাম' || nmx || '! 👋 আপনার কী জানার আছে?'])
                       else public._help_pick(array['Walaikum assalam' || nmx || '! 😊 How can I help you today?', 'Walaikum assalam' || nmx || '! 👋 What would you like to know?']) end;
  elsif mode = 'greet' then
    if waiting then
      reply := case lg when 'bn' then gw_bn || nmx || '! 😊 আপনার বার্তাটি আমাদের টিমের কাছে আছে — তারা এই চ্যাটেই উত্তর দেবেন। ততক্ষণে অন্য কিছু জানার থাকলে বলুন।'
                       else gw_en || nmx || '! 😊 Your message is with our team — they will reply right here. If you need anything else meanwhile, just ask.' end;
    elsif convo then
      reply := case lg when 'bn' then public._help_pick(array[gw_bn || nmx || '! 😊 আর কী জানতে চান?', gw_bn || ' আবার! 👋 বলুন, কীভাবে সাহায্য করতে পারি?'])
                       else public._help_pick(array[gw_en || ' again' || nmx || '! 😊 What can I help you with?', gw_en || nmx || '! 👋 What else would you like to know?']) end;
    else
      reply := case lg when 'bn' then public._help_pick(array[gw_bn || nmx || '! 😊 বলুন, আজ কীভাবে সাহায্য করতে পারি?', gw_bn || nmx || '! 👋 আপনার কী জানার আছে? নিচের প্রশ্ন থেকেও বেছে নিতে পারেন।', gw_bn || nmx || '! 😊 আমি এখানেই আছি — বলুন কী লাগবে।'])
                       else public._help_pick(array[gw_en || nmx || '! 😊 How can I help you today?', gw_en || nmx || '! 👋 What would you like to know? You can also pick one of the questions below.', gw_en || nmx || '! 😊 I am here — tell me what you need.']) end;
    end if;
  elsif mode = 'howru' then
    reply := (case when greeted then (case lg when 'bn' then gw_bn else gw_en end) || '! ' else '' end) ||
             case lg when 'bn' then public._help_pick(array['আমি ভালো আছি, জিজ্ঞেস করার জন্য ধন্যবাদ! 😊 আপনাকে কীভাবে সাহায্য করতে পারি?', 'ভালো আছি, ধন্যবাদ! 😊 আপনি কেমন আছেন? বলুন কী জানতে চান।'])
                     else public._help_pick(array['I am doing well, thank you for asking! 😊 How can I help you?', 'All good here, thanks! 😊 How about you — what can I help you with today?']) end;
  elsif mode = 'thanks' then
    reply := case lg when 'bn' then public._help_pick(array['আপনাকেও ধন্যবাদ! 😊 আর কিছু লাগলে নির্দ্বিধায় লিখুন।', 'সাহায্য করতে পেরে ভালো লাগলো! 😊', 'কোনো সমস্যা নেই! 🙌 দরকার হলে আবার লিখবেন।'])
                     else public._help_pick(array['You are welcome! 😊 Write here anytime if you need anything else.', 'Happy to help! 😊', 'Anytime! 🙌 If anything else comes up, just write.']) end;
  elsif mode = 'ack' then
    reply := case when waiting then (case lg when 'bn' then 'ঠিক আছে 👍 আমাদের টিম শিগগিরই এই চ্যাটে উত্তর দেবে — কয়েক মিনিট পর আবার দেখে নিন।' else 'Okay 👍 Our team will reply right here soon — please check back in a few minutes.' end)
                  else (case lg when 'bn' then public._help_pick(array['👍 ঠিক আছে! আর কিছু জানার থাকলে লিখুন।', 'আচ্ছা! 😊 কিছু লাগলে বলবেন।'])
                                else public._help_pick(array['👍 Sure! Write here if you have any other question.', 'Okay! 😊 I am here if you need anything.', 'Alright 👍 Let me know if there is anything else.']) end) end;
  elsif mode = 'done' then
    reply := case when waiting then (case lg when 'bn' then 'ঠিক আছে! 😊 আপনার আগের বার্তার উত্তর আমাদের টিম এই চ্যাটেই দেবে।' else 'Alright! 😊 Our team will still reply here to your earlier message.' end)
                  else (case lg when 'bn' then public._help_pick(array['ঠিক আছে! 😊 পরে কিছু লাগলে এখানেই লিখবেন।', 'আচ্ছা, ধন্যবাদ! 🙏 দরকার হলে আবার লিখবেন।'])
                                else public._help_pick(array['Alright! 😊 If anything comes up later, just write here.', 'No problem! 🙏 We are always here if you need us.']) end) end;
  elsif mode = 'bye' then
    reply := case lg when 'bn' then public._help_pick(array['ভালো থাকবেন! 👋 প্রয়োজনে আবার লিখবেন।', 'আল্লাহ হাফেজ! 😊 দরকার হলেই আবার লিখবেন।'])
                     else public._help_pick(array['Take care! 👋 We are here whenever you need us.', 'Bye for now! 😊 Come back anytime.']) end;
    if waiting then reply := reply || case lg when 'bn' then ' আপনার বার্তার উত্তর এই চ্যাটেই পাবেন।' else ' Our team will still reply to you here.' end; end if;
  elsif mode = 'praise' then
    reply := case lg when 'bn' then public._help_pick(array['শুনে ভালো লাগলো! 😊 আর কিছু জানার থাকলে লিখুন।', 'ধন্যবাদ! 🙏 আর কীভাবে সাহায্য করতে পারি?'])
                     else public._help_pick(array['Glad that helped! 😊 Write again if you need anything else.', 'Thank you, that is kind of you! 🙏 Anything else I can help with?']) end;
  elsif mode = 'sorry' then
    reply := case lg when 'bn' then 'কোনো সমস্যা নেই! 😊 বলুন, কীভাবে সাহায্য করতে পারি?' else 'No problem at all! 😊 How can I help?' end;
  elsif mode = 'yes' then
    reply := case lg when 'bn' then 'ঠিক আছে! 😊 কী লাগবে একটু বিস্তারিত লিখুন, অথবা নিচের প্রশ্নগুলো থেকে বেছে নিন।' else 'Great! 😊 Tell me a little more about what you need, or pick one of the questions below.' end;
  elsif mode = 'vague' then
    reply := case lg when 'bn' then 'ঠিক বুঝতে পারিনি 🙂 আপনার প্রশ্নটি কয়েকটি শব্দে লিখবেন? নিচের প্রশ্ন থেকেও বেছে নিতে পারেন।' else 'I did not quite get that 🙂 Could you write your question in a few words? You can also pick one of the questions below.' end;
  elsif mode = 'robot' then
    reply := case lg when 'bn' then 'আমি VOSB-এর স্বয়ংক্রিয় সহায়ক — সাধারণ প্রশ্নের উত্তর সঙ্গে সঙ্গে দিই। আমার পেছনে VOSB-এর আসল টিম আছে। কোনো মানুষের সাথে কথা বলতে চাইলে লিখুন “টিমের সাথে কথা বলতে চাই”, আমি আপনার বার্তা তাদের কাছে পৌঁছে দেব।'
                     else 'I am the VOSB automated helper — I answer common questions instantly. Behind me there is a real VOSB team. If you would like to talk to a person, write “I want to talk to the team” and I will pass your message on.' end;
  elsif mode in ('human', 'nomatch') then
    esc := true; cneed := mt is null and coalesce(ct, t.contact) is null;
    if mode = 'human' then
      reply := case lg when 'bn' then 'ধন্যবাদ! আমি আপনার অনুরোধ VOSB টিমকে জানিয়ে দিলাম।' else 'Thank you! I have passed this to the VOSB team.' end || wnote || mnote || ' 🙏';
    else
      reply := case lg when 'bn' then 'আপনার বার্তা পেয়েছি। হুবহু মিলে যাওয়া উত্তর আমার কাছে নেই — নিচের কাছাকাছি প্রশ্নগুলোর কোনোটি কাজে লাগলে চাপ দিন। বিষয়টি আমি VOSB টিমকেও জানিয়ে রাখলাম।'
                       else 'Thanks for your message. I do not have an exact answer, but one of the closest questions below may help — just tap it. I have also passed this to the VOSB team.' end || wnote || mnote || ' 🙏';
    end if;
    if cneed then reply := reply || case lg when 'bn' then E'\n\nপেজ ছেড়ে গেলে নিচে আপনার ইমেইল দিয়ে যান — টিমের উত্তর ইমেইলেও পৌঁছে যাবে। (মোবাইল নম্বরও দিতে পারেন।)' else E'\n\nIf you leave this page, add your e-mail below — the team''s reply will reach your inbox too. (A mobile number works as well.)' end; end if;
  elsif mode = 'convo' then
    esc := true;
    if lastb is null or not (lastb like any (ack_prefix)) then
      reply := case lg when 'bn' then public._help_pick(array['ধন্যবাদ — বার্তাটি টিমকে জানিয়ে দিলাম। তারা এই চ্যাটেই উত্তর দেবেন; একটু সময় লাগতে পারে, কয়েক মিনিট পর আবার দেখে নিন।', 'ঠিক আছে ✓ টিম এটিও দেখবে। উত্তরের জন্য কয়েক মিনিট পর আবার দেখুন।'])
                       else public._help_pick(array['Thanks — I have added that for our team. They will reply right here when they can; it may take a few minutes, so please check back soon.', 'Noted ✓ The team will see this too. Please check back in a few minutes for their reply.']) end || mnote;
    else sugg := '[]'::jsonb; end if;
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
  return jsonb_build_object('status', t.status, 'contact_needed', cneed, 'suggest', sugg, 'mail', mm,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'at', m.created_at) order by m.id) from public.help_messages m where m.thread_id = t.id and m.id > since), '[]'::jsonb));
end $fn$;
