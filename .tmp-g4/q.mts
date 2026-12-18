import {prisma} from '../lib/prisma.ts';
const rows = await prisma.serverError.findMany({orderBy: {at: 'desc'}, take: 4, select: {at: true, service: true, route: true, method: true, requestId: true, message: true}});
console.log(JSON.stringify(rows, null, 1));
await prisma.$disconnect();
