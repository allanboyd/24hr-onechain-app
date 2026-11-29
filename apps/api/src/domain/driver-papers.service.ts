// V3-24: driver papers. Seen and kept by the people who edit drivers and by the warehouse managers; a file opens through a
// link that lasts five minutes, made for the person who asked.
import { Inject, Injectable } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { driverPaperError, mayDriverPapers } from '@btw/api/rules';
import type { DriverPaper, DriverPaperInput } from '@btw/api/types';
import type { Principal } from '../auth/principal';
import { auditNote } from '../common/audit-context';
import { fail, forbidden, notFound } from '../common/errors';
import { iso, uid } from '../common/ids';
import { db, schema as t } from '../db/client';
import { FILES, type FilesPort } from '../integrations/ports';

@Injectable()
export class DriverPapersService {
  constructor(@Inject(FILES) private readonly files: FilesPort) {}
  private allow(p: Principal) { if (!mayDriverPapers(p.roles)) forbidden('Driver papers are for the people who edit drivers and the warehouse managers'); }
  private out(r: typeof t.driverPapers.$inferSelect): DriverPaper {
    return { id: r.id, driverId: r.driverId, kind: r.kind as DriverPaper['kind'], number: r.number ?? undefined, fileName: r.fileName, expires: r.expires ?? undefined, byUserId: r.byUserId, at: new Date(r.at).toISOString() };
  }
  async list(p: Principal) { this.allow(p); return (await db.select().from(t.driverPapers).orderBy(desc(t.driverPapers.at))).map((r) => this.out(r)); }
  async add(p: Principal, driverId: string, input: DriverPaperInput) {
    this.allow(p);
    const err = driverPaperError(input ?? {});
    if (err) fail(err, 422);
    const [d] = await db.select().from(t.drivers).where(eq(t.drivers.id, driverId));
    if (!d) notFound('Driver');
    if (!(await this.files.get(input.fileId))) fail('Upload the file again', 422);
    const [row] = await db.insert(t.driverPapers).values({ id: uid('dp'), driverId, kind: input.kind, number: input.number?.trim() || null, fileId: input.fileId, fileName: input.fileName.trim(), expires: input.expires || null, byUserId: p.id, at: iso() }).returning();
    auditNote({ recordType: 'driver', recordId: driverId, summary: `${d!.name}: ${input.kind} added${input.expires ? `, valid to ${input.expires}` : ''}` });
    return this.out(row);
  }
  async remove(p: Principal, id: string) {
    this.allow(p);
    const [r] = await db.delete(t.driverPapers).where(eq(t.driverPapers.id, id)).returning();
    if (!r) notFound('Paper');
    auditNote({ recordType: 'driver', recordId: r!.driverId, summary: `${r!.kind} removed (${r!.fileName})` });
    return { ok: true };
  }
  async link(p: Principal, id: string) {
    this.allow(p);
    const [r] = await db.select().from(t.driverPapers).where(eq(t.driverPapers.id, id));
    if (!r) notFound('Paper');
    return { url: this.files.signedUrl?.(r!.fileId, 300) ?? '', name: r!.fileName };
  }
}
