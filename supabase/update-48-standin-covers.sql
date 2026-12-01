-- 1 Dec 2026: articles without a cover picture get a fitting stand-in cover taken from a picture we already have.
-- * cover_library: a curated list of generic pictures (port, bank, shopping, factory, ...) that were captioned as file / symbolic / illustrative photos
--   in earlier articles, each with keywords (English + Bangla). Pictures of specific events or people are NOT used, except the Musk file photo for Musk/SpaceX/Tesla stories.
-- * _pick_cover(): scores the article title (x3) and summary (x1) against the keywords; best score wins (needs >= 2), ties are spread by article id;
--   no keyword match -> a neutral "symbolic image of US dollars" for business / market / international articles, otherwise no stand-in.
-- * trigger: when a published article has no cover (new article, or a draft that gets published) the stand-in is set and marked posts.image_standin = true.
--   The caption is only filled when empty (so the reader sees "file photo" / "symbolic image"). When an editor sets a real cover the mark is cleared.
alter table public.posts add column if not exists image_standin boolean not null default false;

create table if not exists public.cover_library (
  id serial primary key,
  image_url text not null,
  alt_en text not null default 'Illustrative image',
  alt_bn text not null default 'প্রতীকী ছবি',
  kw text[] not null,
  fallback_cats text[] not null default '{}',
  donor_post uuid,
  active boolean not null default true
);
alter table public.cover_library enable row level security;

create or replace function public._kw_hits(txt text, kws text[]) returns integer language sql immutable set search_path = public as $$
  select coalesce(sum(case when k ~ '[^\x01-\x7f]' then (position(k in txt) > 0)::int else (txt ~ ('\y' || k || '\y'))::int end), 0)::int from unnest(kws) k
$$;

create or replace function public._pick_cover(t_en text, ex_en text, t_bn text, ex_bn text, cat text, pid uuid)
returns table (image_url text, alt_en text, alt_bn text) language plpgsql stable set search_path = public as $$
declare ti text := lower(coalesce(t_en, '') || ' ' || coalesce(t_bn, '')); ex text := lower(coalesce(ex_en, '') || ' ' || coalesce(ex_bn, '')); r record;
begin
  select l.*, 3 * public._kw_hits(ti, l.kw) + public._kw_hits(ex, l.kw) as score into r
    from public.cover_library l where l.active order by score desc, hashtext(coalesce(pid::text, '') || l.id::text) limit 1;
  if found and r.score >= 2 then return query select r.image_url, r.alt_en, r.alt_bn; return; end if;
  select l.* into r from public.cover_library l where l.active and cat = any (l.fallback_cats) order by hashtext(coalesce(pid::text, '') || l.id::text) limit 1;
  if found then return query select r.image_url, r.alt_en, r.alt_bn; end if;
end $$;
revoke all on function public._kw_hits(text, text[]) from public, anon, authenticated;
revoke all on function public._pick_cover(text, text, text, text, text, uuid) from public, anon, authenticated;

create or replace function public.trg_standin_cover() returns trigger language plpgsql security definer set search_path = public as $$
declare c record;
begin
  if tg_op = 'UPDATE' and new.image_url is distinct from old.image_url and new.image_standin is not distinct from old.image_standin then
    new.image_standin := false;                      -- somebody set a real cover
  end if;
  if coalesce(new.image_url, '') = '' and new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    select * into c from public._pick_cover(new.title_en, new.excerpt_en, new.title_bn, new.excerpt_bn, new.category, new.id);
    if found and c.image_url is not null then
      new.image_url := c.image_url; new.image_standin := true;
      new.image_alt_en := coalesce(nullif(new.image_alt_en, ''), c.alt_en);
      new.image_alt_bn := coalesce(nullif(new.image_alt_bn, ''), c.alt_bn);
      new.image_alt := coalesce(nullif(new.image_alt, ''), c.alt_en);
    end if;
  end if;
  return new;
end $$;
revoke all on function public.trg_standin_cover() from public, anon, authenticated;
drop trigger if exists trg_standin_cover on public.posts;
create trigger trg_standin_cover before insert or update of status, image_url on public.posts for each row execute function public.trg_standin_cover();

-- the library (pictures already in our storage, captions copied from the original article so the photo credit stays)
insert into public.cover_library (image_url, alt_en, alt_bn, kw, fallback_cats, donor_post)
select p.image_url,
       coalesce(nullif(p.image_alt_en, ''), case when p.image_alt !~ '[ঀ-৿]' then nullif(p.image_alt, '') end, v.fb_en),
       coalesce(nullif(p.image_alt_bn, ''), case when p.image_alt ~ '[ঀ-৿]' then nullif(p.image_alt, '') end, v.fb_bn),
       v.kw, v.fb_cats, p.id
from (values
 ('f1fae441', 'Chattogram Port. File photo', 'চট্টগ্রাম বন্দর। ফাইল ছবি', array['port','ports','chattogram','chittagong','ctg','container','containers','terminal','shipping','ship','ships','vessel','vessels','cargo','customs','jetty','harbour','logistics','freight','shipment','বন্দর','জাহাজ','কনটেইনার','কাস্টমস'], '{}'::text[]),
 ('28ad4e98', 'Chattogram container terminal. File photo', 'চট্টগ্রাম কনটেইনার টার্মিনাল। ফাইল ছবি', array['port','ports','chattogram','chittagong','ctg','container','containers','terminal','cct','shipping','ship','vessel','cargo','customs','jetty','logistics','freight','shipment','বন্দর','জাহাজ','কনটেইনার','কাস্টমস'], '{}'::text[]),
 ('141251a4', 'Mongla port. File photo', 'মোংলা বন্দর। ফাইল ছবি', array['mongla','port','ports','container','terminal','import','imports','shipment','trade deficit','trade gap','logistics','cargo','freight','মোংলা','বন্দর','আমদানি'], '{}'::text[]),
 ('9a1b98cc', 'Bank (illustrative image)', 'ব্যাংক। প্রতীকী ছবি', array['bank','banks','banking','lender','lenders','loan','loans','npl','default','defaulted','deposit','deposits','credit','ব্যাংক','ঋণ','খেলাপি'], '{}'::text[]),
 ('3589f3c1', 'Bangladesh Bank. File photo', 'বাংলাদেশ ব্যাংক। ফাইল ছবি', array['bangladesh bank','central bank','cenbank','governor','monetary','policy rate','bb','mediator','mediators','বাংলাদেশ ব্যাংক','কেন্দ্রীয় ব্যাংক','গভর্নর'], '{}'::text[]),
 ('c8e9f6a2', 'Symbolic image of US dollars', 'প্রতীকী ছবি: মার্কিন ডলার', array['dollar','dollars','usd','currency','remittance','remittances','forex','reserve','reserves','exchange rate','foreign loan','debt','investment','investments','invest','fdi','investor','investors','funding','capital','finance','ডলার','রেমিট্যান্স','বিনিয়োগ','মুদ্রা'], array['business','market','international']),
 ('c30f4981', 'Shopping at a US mall. Photo: Pexels', 'যুক্তরাষ্ট্রের শপিং মলে কেনাকাটা। ছবি: পেক্সেলস', array['shopping','shoppers','shopper','retail','retailers','black friday','cyber monday','e-commerce','ecommerce','consumer','consumers','discount','discounts','sales','mall','holiday','কেনাকাটা','শপিং','খুচরা','ই-কমার্স'], '{}'::text[]),
 ('6a1bd0f1', 'Symbolic image', 'প্রতীকী ছবি', array['leather','footwear','shoe','shoes','leathertech','sandals','tannery','চামড়া','জুতা'], '{}'::text[]),
 ('b4609890', 'Garment factory. File photo', 'তৈরি পোশাক কারখানা। ফাইল ছবি', array['garment','garments','rmg','textile','textiles','apparel','factory','factories','manufacturing','manufacturers','industrial','industry','spinning','knitwear','buyers','পোশাক','গার্মেন্ট','কারখানা','শিল্প','বস্ত্র'], '{}'::text[]),
 ('a2e8548c', 'Gold. Photo: Pexels', 'সোনা। ছবি: পেক্সেলস', array['gold','bullion','jewellery','jewelry','bhori','vori','ornaments','সোনা','স্বর্ণ'], '{}'::text[]),
 ('81c0959d', 'Fuel oil. File photo: Reuters', 'জ্বালানি তেল। ফাইল ছবি: রয়টার্স', array['oil','fuel','crude','petroleum','diesel','petrol','lng','energy','gas','opec','refinery','তেল','জ্বালানি','গ্যাস','ডিজেল'], '{}'::text[]),
 ('8dac0aef', 'Symbolic image of savings', 'সঞ্চয়ের প্রতীকী ছবি', array['savings','saving','pension','insurance','sanchaypatra','dps','সঞ্চয়','বিমা','পেনশন'], '{}'::text[]),
 ('73160b3b', 'Income tax return, symbolic image', 'আয়কর রিটার্ন। প্রতীকী ছবি', array['tax','taxes','vat','nbr','revenue','income tax','আয়কর','ভ্যাট','এনবিআর'], '{}'::text[]),
 ('a1fbf653', 'Stock market graphics', 'শেয়ারবাজারের গ্রাফিক্স', array['stock','stocks','dse','cse','shares','share price','bourse','index','turnover','securities','trading','ipo','শেয়ার','পুঁজিবাজার','ডিএসই','সিএসই'], '{}'::text[]),
 ('05e1ee36', 'Hazrat Shahjalal International Airport. File photo', 'হজরত শাহজালাল আন্তর্জাতিক বিমানবন্দর। ফাইল ছবি', array['airport','airports','aviation','flight','flights','airline','airlines','terminal 3','biman','passengers','বিমানবন্দর','বিমান','ফ্লাইট'], '{}'::text[]),
 ('6becc246', 'A model of a satellite over an image of the Earth, illustrative image', 'পৃথিবীর ছবির ওপর স্যাটেলাইটের প্রতিকৃতি। প্রতীকী ছবি', array['satellite','satellites','space','spacex','orbit','starlink','rocket','স্যাটেলাইট','মহাকাশ'], '{}'::text[]),
 ('5375d9c9', 'Elon Musk. File photo: AFP', 'ইলন মাস্ক। ফাইল ছবি: এএফপি', array['musk','elon','tesla','spacex'], '{}'::text[])
) as v(pre, fb_en, fb_bn, kw, fb_cats)
join public.posts p on left(p.id::text, 8) = v.pre
where p.image_url is not null and p.image_url <> ''
  and not exists (select 1 from public.cover_library l where l.donor_post = p.id);
