import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { navigationGraph } from '@/lib/tree-navigation-graph';
import type { TreeNode, SpouseNode } from '@/types';

const headers = { 'Cache-Control': 'no-store, max-age=0, must-revalidate' };
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });

// Public, read-only, and scoped exactly like the existing tree's historical
// component + explicit family members. Never return private contact fields.
export async function GET(request: NextRequest) {
  try {
    const rootId = request.nextUrl.searchParams.get('rootId');
    const target = request.nextUrl.searchParams.get('personId') || rootId;
    const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 100);
    if (!rootId || !target) return reply({ success: false, error: 'A family root is required.' }, 400);
    const [family, activePeople, edges] = await Promise.all([
      prisma.family.findUnique({ where: { rootPersonId: rootId }, select: { id: true } }),
      prisma.person.findMany({ where: { deletedAt: null }, select: { id: true } }),
      prisma.relationship.findMany({
        where: { type: { in: ['PARENT_CHILD', 'SPOUSE'] } },
        select: { type: true, parentId: true, childId: true, spouse1Id: true, spouse2Id: true, startDate: true, endDate: true },
        orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);
    const active = new Set(activePeople.map(person => person.id));
    if (!active.has(rootId)) return reply({ success: false, error: 'Family unavailable.' }, 404);
    const links = family ? await prisma.familyPerson.findMany({ where: { familyId: family.id }, select: { personId: true } }) : [];
    const graph = navigationGraph(edges, active);
    const allowed = graph.scope([rootId, ...links.map(link => link.personId)]);
    if (!allowed.has(target)) return reply({ success: false, error: 'Person unavailable in this family.' }, 404);

    let matches: string[] = [];
    const trail = graph.path(rootId, target);
    let ids: Set<string>;
    if (q) {
      const tokens = q.split(/\s+/).slice(0, 8);
      const rows = await prisma.person.findMany({
        where: { id: { in: [...allowed] }, deletedAt: null, AND: tokens.map(token => ({
          OR: [{ firstName: { contains: token, mode: 'insensitive' } }, { lastName: { contains: token, mode: 'insensitive' } }, { middleName: { contains: token, mode: 'insensitive' } }, { maidenName: { contains: token, mode: 'insensitive' } }, { nickname: { contains: token, mode: 'insensitive' } }],
        })) },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
        select: { id: true }, take: 25,
      });
      matches = rows.map(row => row.id);
      ids = graph.neighborhood(matches);
    } else ids = graph.branch(trail ?? [target]);
    const rows = await prisma.person.findMany({
      where: { id: { in: [...ids].filter(id => allowed.has(id)) }, deletedAt: null },
      select: { id: true, firstName: true, lastName: true, gender: true, birthDate: true, deathDate: true, isLiving: true, isVerified: true, maidenName: true, occupation: true, profileImage: { select: { url: true } } },
    });
    const basic = new Map<string, TreeNode>(rows.map(p => [p.id, {
      id: p.id, name: p.firstName + ' ' + p.lastName, firstName: p.firstName, lastName: p.lastName,
      gender: p.gender ?? undefined, birthDate: p.birthDate?.toISOString(), deathDate: p.deathDate?.toISOString(),
      isLiving: p.isLiving, isVerified: p.isVerified, profileImage: p.profileImage?.url,
      parentIds: [...(graph.parents.get(p.id) ?? [])],
      attributes: { birthYear: p.birthDate?.toISOString().slice(0, 4), maidenName: p.maidenName ?? undefined, occupation: p.occupation ?? undefined },
    }]));
    const nodes = [...basic.values()].map(person => {
      const partners: SpouseNode[] = [];
      for (const [id, edge] of graph.spouses.get(person.id) ?? []) {
        const spouse = basic.get(id);
        if (spouse) partners.push({ ...spouse, marriageDate: edge.startDate?.toISOString(), divorceDate: edge.endDate?.toISOString(), marriageOrder: partners.length + 1 });
      }
      return { ...person, spouses: partners };
    });
    return reply({ success: true, nodes, matches, path: trail });
  } catch (error) {
    console.error('Tree navigation read failed:', error);
    return reply({ success: false, error: 'Unable to load family branch.' }, 500);
  }
}
