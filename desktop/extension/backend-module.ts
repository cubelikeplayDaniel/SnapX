import { ContainerModule, injectable, decorate } from '@theia/core/shared/inversify';
import { DefaultWorkspaceServer, RecentWorkspacePathsData } from '@theia/workspace/lib/node/default-workspace-server';
import URI from '@theia/core/lib/common/uri';
import * as path from 'node:path';

// Theia records roots at both startup and shutdown. Filter at its persistence
// boundary so a private draft can never become a recent folder.
class PrivateWorkspaceServer extends DefaultWorkspaceServer {
  private isPrivate(raw: string) {
    const root = process.env.SX_UNTITLED_DIRECTORY;
    if (!root) return false;
    const file = new URI(raw).path.fsPath();
    const relative = path.relative(root, file);
    return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
  }
  override async getRecentWorkspaces() {
    return (await super.getRecentWorkspaces()).filter(uri => !this.isPrivate(uri));
  }
  protected override async writeToUserHome(data: RecentWorkspacePathsData) {
    return super.writeToUserHome({ recentRoots: data.recentRoots.filter(uri => !this.isPrivate(uri)) });
  }
}
decorate(injectable(), PrivateWorkspaceServer);
export default new ContainerModule((_bind, _unbind, _bound, rebind) => {
  rebind(DefaultWorkspaceServer).to(PrivateWorkspaceServer).inSingletonScope();
});
