-- Match Al-Khatib's public name and the product categories shown on its page.
update public.stores
set name = 'عطورات الخطيب',
    tags = array['عطورات', 'هدايا', 'مكياجات', 'ساعات', 'إكسسوارات', 'ألعاب']
where name = 'الخطيب'
  and kind = 'accessories_gifts';
