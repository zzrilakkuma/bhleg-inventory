"use client";

import { RoleGate } from '../role-gate';
import Rules from './sections/Rules';
import Members from './sections/Members';
import Emergency from './sections/Emergency';
import Roles from './sections/Roles';
import Notifications from './sections/Notifications';

export default function SettingsPage() {
  return (
    <RoleGate accountant>
      <p className="caps">Settings</p>
      <h1 className="page-title mb-2">設定</h1>
      <nav className="flex gap-4 mb-4 text-sm text-on-surface-variant">
        <a href="#rules" className="py-2 underline underline-offset-4 hover:text-on-surface">規則</a>
        <a href="#members" className="py-2 underline underline-offset-4 hover:text-on-surface">成員</a>
        <a href="#emergency" className="py-2 underline underline-offset-4 hover:text-on-surface">緊急狀態</a>
        <a href="#roles" className="py-2 underline underline-offset-4 hover:text-on-surface">角色</a>
        <a href="#notifications" className="py-2 underline underline-offset-4 hover:text-on-surface">通知</a>
      </nav>
      <section id="rules" className="scroll-mt-4"><Rules /></section>
      <section id="members" className="scroll-mt-4"><Members /></section>
      <section id="emergency" className="scroll-mt-4"><Emergency /></section>
      <section id="roles" className="scroll-mt-4"><Roles /></section>
      <section id="notifications" className="scroll-mt-4"><Notifications /></section>
    </RoleGate>
  );
}
