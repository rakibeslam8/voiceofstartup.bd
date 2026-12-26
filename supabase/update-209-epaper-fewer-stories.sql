-- update-209: fewer stories per e-paper page (like a real newspaper: a few stories, each printed with its full text)
-- Same function as before (update-205), only the numbers of stories per page change:
--   front 6 (unchanged), business 6 (was 12), tech 6 (was 11), founders 5 (was 8), market 6 (was 10), funding 6 (was 9), opportunities 6 (was 10), stock page 5 (was 7)
create or replace function public.epaper_build(p_date date, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare ex record; had boolean; new_id uuid; used uuid[] := '{}'; pg jsonb := '[]'::jsonb; a jsonb; i int; names text[] := array['প্রথম পাতা','ব্যবসা ও অর্থনীতি','স্টার্টআপ ও প্রযুক্তি','ফাউন্ডার স্টোরি ও সাক্ষাৎকার','বাজার ও আন্তর্জাতিক বাণিজ্য','ফান্ডিং ও বিনিয়োগ','সুযোগ, নীতি ও চাকরি','শেষের পাতা · পুঁজিবাজার'];
  pages_arr jsonb[] := array[null,null,null,null,null,null,null,null]::jsonb[];
  re_fund text := 'বিনিয়োগ|তহবিল|ফান্ড|ভিসি|ইনভেস্ট|funding|invest';
  re_start text := 'স্টার্টআপ|startup|এআই|ফিনটেক|অ্যাপ|ই-কমার্স|প্ল্যাটফর্ম';
  re_stock text := 'শেয়ার|পুঁজিবাজার|ডিএসই|সিএসই|বিএসইসি|স্টক|স্ক্রিপ';
begin
  select * into ex from public.epaper_editions where edition_date = p_date;
  had := found;
  if had and ex.status = 'live' then return jsonb_build_object('skipped', 'live'); end if;
  if had and not p_force then return jsonb_build_object('skipped', 'draft'); end if;

  a := public._epaper_front(6);           pages_arr[1] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['funding'], re_fund, 6, used);                          pages_arr[6] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(null, re_stock, 5, used);                                     pages_arr[8] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['tech'], re_start, 6, used);                            pages_arr[3] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['founder','interview'], null, 5, used);                 pages_arr[4] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['market','international'], null, 6, used);              pages_arr[5] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['opportunity','events'], null, 6, used);                pages_arr[7] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['business'], null, 6, used);                            pages_arr[2] := a;

  for i in 1..8 loop
    pg := pg || jsonb_build_array(jsonb_build_object('n', i, 'name', names[i], 'items', coalesce(pages_arr[i], '[]'::jsonb)));
  end loop;

  if had then
    update public.epaper_editions set pages = pg, built_at = now(), edited_at = null where id = ex.id;
    return jsonb_build_object('rebuilt', true, 'id', ex.id);
  end if;
  insert into public.epaper_editions (edition_date, pages) values (p_date, pg) returning id into new_id;
  return jsonb_build_object('built', true, 'id', new_id);
end $function$;
