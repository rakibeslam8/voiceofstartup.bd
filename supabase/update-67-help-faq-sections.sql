-- update-67: each page shows ITS OWN questions first (PR, List your company, Contact, Competition), then the shared ones
--  * help_faq_list: page-specific first, then shared; up to 10
--  * more page-specific questions shown as quick questions
--  * "How long until you reply?" now explains that a real person answers, it can take minutes, and the e-mail copy
--  * two more PR answers (order tracking, reach / media kit)
create or replace function public.help_faq_list(p_page text)
returns table(id uuid, topic text, q_en text, q_bn text)
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.rl_hit('help_faq', 120, 600) then return; end if;
  return query select f.id, f.topic, f.q_en, f.q_bn from public.help_faq f
    where f.active and f.show_chip and (cardinality(f.pages) = 0 or p_page = any (f.pages))
    order by (case when cardinality(f.pages) = 0 then 1 else 0 end), f.sort, f.created_at limit 10;
end $fn$;

update public.help_faq set show_chip = true where active and pages && array['pr'] and sort in (53, 80, 81);
update public.help_faq set show_chip = true where active and pages && array['list-your-company'] and sort in (43, 70, 71);
update public.help_faq set show_chip = true where active and pages && array['contact'] and sort in (22, 26, 28);

update public.help_faq set
  a_en = 'A real person from the VOSB team answers here. It can take a little while — usually a few minutes, longer outside office hours — so please check this chat again after a few minutes. If you are signed in you get a notification, and if you left your e-mail we also send every reply to your inbox. If you leave this page without an e-mail, add one so you do not miss the answer.',
  a_bn = 'VOSB টিমের একজন আসল মানুষ এখানেই উত্তর দেন। একটু সময় লাগতে পারে — সাধারণত কয়েক মিনিট, অফিস সময়ের বাইরে আরও বেশি — তাই কয়েক মিনিট পর এই চ্যাট আবার দেখুন। সাইন-ইন করা থাকলে নোটিফিকেশন পাবেন, আর ইমেইল দিয়ে রাখলে প্রতিটি উত্তর আপনার ইনবক্সেও পাঠানো হয়। ইমেইল না দিয়ে পেজ ছাড়লে একটি ইমেইল দিয়ে যান, যাতে উত্তর মিস না হয়।'
where q_en = 'How long until you reply?' and pages = '{}';

insert into public.help_faq (topic, pages, q_en, q_bn, a_en, a_bn, kw, sort, show_chip, active)
select 'pr', array['pr'], 'Where can I see my orders and their status?', 'আমার অর্ডার ও তার অবস্থা কোথায় দেখব?',
  E'Sign in and open “My orders” on this page (or your account). Every order shows its status — waiting for payment check, confirmed, published, or if something is needed from you. You also get a notification when the status changes.',
  E'সাইন-ইন করে এই পেজের “আমার অর্ডার” (বা আপনার অ্যাকাউন্ট) খুলুন। প্রতিটি অর্ডারের অবস্থা দেখা যায় — পেমেন্ট যাচাই চলছে, নিশ্চিত, প্রকাশিত, অথবা আপনার কাছ থেকে কিছু লাগলে সেটিও। অবস্থা বদলালে নোটিফিকেশনও পাবেন।',
  array['my order', 'my orders', 'order status', 'track order', 'where is my order', 'check order', 'অর্ডার স্ট্যাটাস', 'আমার অর্ডার', 'অর্ডারের অবস্থা', 'অর্ডার দেখব'], 55, true, true
where not exists (select 1 from public.help_faq where q_en = 'Where can I see my orders and their status?');

insert into public.help_faq (topic, pages, q_en, q_bn, a_en, a_bn, kw, sort, show_chip, active)
select 'pr', array['pr'], 'How many people will see my post? Is there a media kit?', 'আমার পোস্ট কতজন দেখবে? মিডিয়া কিট আছে?',
  E'The reach card at the top of this page shows our typical views per post and per month, and the media-kit button downloads the full PDF. These are averages from past posts — we never guarantee a fixed number of views, sales or followers.',
  E'এই পেজের উপরের রিচ কার্ডে প্রতি পোস্ট ও প্রতি মাসে আমাদের সাধারণ ভিউ দেখানো আছে, আর মিডিয়া কিট বাটনে পুরো PDF নামানো যায়। এগুলো আগের পোস্টের গড় — নির্দিষ্ট সংখ্যক ভিউ, বিক্রি বা ফলোয়ারের নিশ্চয়তা আমরা দিই না।',
  array['reach', 'how many people', 'views', 'media kit', 'mediakit', 'audience', 'visitors', 'rate card', 'রিচ', 'কতজন', 'ভিউ', 'মিডিয়া কিট', 'অডিয়েন্স'], 56, true, true
where not exists (select 1 from public.help_faq where q_en = 'How many people will see my post? Is there a media kit?');
