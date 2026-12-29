/// <reference types="node" />
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createHostClient} from '@getpaseo/client/node';
export class LocalHost {
 private pending?:Promise<ReturnType<typeof createHostClient>>;private stopped=false;
 constructor(private home:string){}
 async client(){if(!this.pending)this.pending=(async()=>{const info=JSON.parse(readFileSync(join(this.home,'paseo.pid'),'utf8'));
  // New daemons provide a local owner socket instead of a credential file.
  const owner = info.ownerEndpoint;
  const endpoint = owner ?? info.listen;
  if (typeof endpoint !== 'string' || !endpoint) throw Error('Local daemon address unavailable');
  const client = createHostClient(endpoint, {
    clientId: 'folder-routing-' + randomUUID(), clientType: 'cli',
    ...(owner ? {} : { localCredential: () => readFileSync(join(this.home, 'local-credential'), 'utf8').trim() }),
    logger: { debug(){}, info(){}, warn(){}, error(){} },
  });
  try { await client.connect(); } catch (error) { await client.close(); throw error; }
  if(this.stopped){await client.close();throw Error('Plugin closed')}return client;})().catch(error=>{this.pending=undefined;throw error});return this.pending;}
 async close(){this.stopped=true;const client=await this.pending?.catch(()=>null);if(client)await client.close();}
}
