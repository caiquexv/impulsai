begin;
insert into public.demo_partner_restaurants
  (id, name, category, delivery_partner, comer_fora, dine_in, delivery_ticket_cents, summary, gaps, history, scenario_version)
values
  ('bistro-da-vila', 'Bistrô da Vila', 'Italiana', true, 'YES', 'YES', 8500,
   'Cenário para investigar períodos de menor movimento no salão.', array['Movimento no salão por dia a confirmar.'],
   '{"start":"2026-10-01","end":"2026-10-31","orders":560,"weekday_orders":[44,48,56,72,100,132,108],"rating_tenths":46}', 1),
  ('sakura-kitchen', 'Sakura Kitchen', 'Japonesa', true, 'NO', 'YES', 11000,
   'Cenário de preparação para uma eventual entrada no Comer Fora.', array['Objetivos e capacidade presencial a confirmar.'],
   '{"start":"2026-10-01","end":"2026-10-31","orders":420,"rating_tenths":47}', 1),
  ('urban-burger', 'Urban Burger', 'Hamburgueria', true, 'YES', 'YES', 4800,
   'Recorrência baixa no delivery motiva investigar oportunidades de relacionamento.', array['Recorrência presencial não informada.'],
   '{"start":"2026-10-01","end":"2026-10-31","orders":820,"repeat_rate_bps":1200}', 1),
  ('raiz-natural', 'Raiz Natural', 'Alimentação saudável', true, 'YES', 'YES', 5500,
   'Cenário de divulgação orgânica. Confirme se o orçamento promocional é zero.', array['Orçamento e benefícios dependem do proprietário.'],
   '{"start":"2026-10-01","end":"2026-10-31","orders":380,"repeat_rate_bps":3600}', 1),
  ('tempero-da-casa', 'Tempero da Casa', 'Comida brasileira', true, 'NO', 'UNKNOWN', 3500,
   'O delivery concentra pedidos no almoço. A capacidade presencial precisa ser avaliada.',
   array['Operação e capacidade presenciais desconhecidas.'],
   '{"start":"2026-10-01","end":"2026-10-31","orders":610,"lunch_orders":430}', 1),
  ('cafe-horizonte', 'Café Horizonte', 'Cafeteria', true, 'UNKNOWN', 'UNKNOWN', null,
   'Parceiro recente no cenário, com histórico insuficiente para análise.',
   array['Histórico e tíquete no delivery não disponíveis.','Operação presencial e participação no Comer Fora a confirmar.'],
   null, 1)
on conflict (id) do nothing;
commit;
