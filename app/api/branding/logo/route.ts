import {prisma} from '@/lib/prisma';
import {audit} from '@/lib/audit';
import {checkLogo, logoKey, logoPathFor} from '@/lib/branding-logo';
import {refuseCrossSite, userForAction} from '@/lib/http';
import {deleteObject, putObject} from '@/lib/s3';
import {getSetting, invalidateSettings} from '@/lib/settings';

export const dynamic = 'force-dynamic';

/**
 * Upload (POST, one file in `logo`) or remove (DELETE) the college logo
 * (spec §12.4). Super admin only (`settings.manage`), same-site only, audited.
 * The answer carries a `reason` key the Settings screen translates.
 */

async function writeLogo(path: string, key: string): Promise<void> {
  for (const [settingKey, value] of [
    ['branding.logoPath', path],
    ['branding.logoKey', key],
  ] as const) {
    await prisma.setting.upsert({
      where: {key: settingKey},
      create: {key: settingKey, value},
      update: {value},
    });
    invalidateSettings(settingKey);
  }
}

export async function POST(request: Request): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;
  const {user, refusal} = await userForAction('settings.manage');
  if (refusal) return refusal;

  let file: FormDataEntryValue | null = null;
  try {
    file = (await request.formData()).get('logo');
  } catch {
    return Response.json({ok: false, reason: 'empty'}, {status: 400});
  }
  if (!(file instanceof File)) return Response.json({ok: false, reason: 'empty'}, {status: 400});

  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkLogo(bytes);
  if (!check.ok) return Response.json({ok: false, reason: check.reason}, {status: 400});

  const [beforePath, beforeKey]: string[] = await Promise.all([
    getSetting('branding.logoPath'),
    getSetting('branding.logoKey'),
  ]);

  const version = String(Date.now());
  const key = logoKey(version, check.type);
  try {
    await putObject(key, bytes, check.type.mime);
  } catch {
    return Response.json({ok: false, reason: 'storage'}, {status: 503});
  }
  const path = logoPathFor(version);
  await writeLogo(path, key);
  if (beforeKey) await deleteObject(beforeKey).catch(() => undefined);

  await audit({
    actorId: user.id,
    action: 'settings.logoUploaded',
    entity: 'Setting',
    entityId: 'branding.logoPath',
    before: {logoPath: beforePath},
    after: {logoPath: path, bytes: bytes.byteLength, type: check.type.mime},
  });

  return Response.json({ok: true, logoPath: path});
}

export async function DELETE(request: Request): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;
  const {user, refusal} = await userForAction('settings.manage');
  if (refusal) return refusal;

  const [beforePath, beforeKey]: string[] = await Promise.all([
    getSetting('branding.logoPath'),
    getSetting('branding.logoKey'),
  ]);
  await writeLogo('', '');
  if (beforeKey) await deleteObject(beforeKey).catch(() => undefined);

  await audit({
    actorId: user.id,
    action: 'settings.logoRemoved',
    entity: 'Setting',
    entityId: 'branding.logoPath',
    before: {logoPath: beforePath},
    after: {logoPath: ''},
  });

  return Response.json({ok: true});
}
