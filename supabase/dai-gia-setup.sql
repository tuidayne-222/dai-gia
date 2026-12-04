-- Đại Gia: bảng dữ liệu theo từng người dùng (chạy 1 lần trong Supabase → SQL Editor)
create table if not exists public.dai_gia_docs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key text not null,            -- 'm-YYYY-MM' (từng tháng) hoặc 'fixed-tpl' (mẫu chi cố định)
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.dai_gia_docs enable row level security;

create policy "dai_gia_own_select" on public.dai_gia_docs for select using (auth.uid() = user_id);
create policy "dai_gia_own_insert" on public.dai_gia_docs for insert with check (auth.uid() = user_id);
create policy "dai_gia_own_update" on public.dai_gia_docs for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "dai_gia_own_delete" on public.dai_gia_docs for delete using (auth.uid() = user_id);

-- Cấp quyền cho người đã đăng nhập (bắt buộc, nếu không sẽ báo "permission denied")
grant select, insert, update, delete on public.dai_gia_docs to authenticated;
