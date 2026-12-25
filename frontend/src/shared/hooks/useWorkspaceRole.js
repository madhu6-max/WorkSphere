import { useContext } from 'react';
import { RoleContext } from '../context/roleContextInstance';

export function useWorkspaceRole() {
  const context = useContext(RoleContext);
  if (!context) {
    throw new Error('useWorkspaceRole must be used within a RoleProvider.');
  }
  return context;
}
