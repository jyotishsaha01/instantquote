alter table public.workspace_website_integrations
  add column widget_mode text not null default 'inline' check (widget_mode in ('inline', 'popup')),
  add column popup_settings jsonb not null default '{"label":"Get a Quote","color":null,"position":"right","style":"both","floating":false}'::jsonb,
  add constraint website_widget_connector check (
    widget_mode = 'inline' or (method = 'inline' and platform in ('wordpress', 'elementor'))
  ),
  add constraint website_popup_settings check (
    jsonb_typeof(popup_settings) = 'object'
    and popup_settings ?& array['label','color','position','style','floating']
    and popup_settings - array['label','color','position','style','floating'] = '{}'::jsonb
    and jsonb_typeof(popup_settings->'label') = 'string'
    and char_length(btrim(popup_settings->>'label')) between 1 and 40
    and popup_settings->>'label' !~ '[[:cntrl:]]'
    and (popup_settings->'color' = 'null'::jsonb or coalesce(popup_settings->>'color' ~ '^#[0-9a-f]{6}$', false))
    and coalesce(popup_settings->>'position' in ('left','right'), false)
    and coalesce(popup_settings->>'style' in ('text','icon','both'), false)
    and jsonb_typeof(popup_settings->'floating') = 'boolean'
  );
