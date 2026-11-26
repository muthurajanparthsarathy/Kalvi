-- CreateIndex
CREATE INDEX "audit_logs_college_id_actor_id_created_at_idx" ON "audit_logs"("college_id", "actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_college_id_entity_type_created_at_idx" ON "audit_logs"("college_id", "entity_type", "created_at");

-- CreateIndex
CREATE INDEX "batches_degree_id_status_idx" ON "batches"("degree_id", "status");

-- CreateIndex
CREATE INDEX "departments_degree_id_idx" ON "departments"("degree_id");

-- CreateIndex
CREATE INDEX "email_messages_user_id_created_at_idx" ON "email_messages"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "import_jobs_college_id_kind_status_idx" ON "import_jobs"("college_id", "kind", "status");

-- CreateIndex
CREATE INDEX "module_access_college_id_module_key_enabled_idx" ON "module_access"("college_id", "module_key", "enabled");

-- CreateIndex
CREATE INDEX "participation_invitations_state_sent_at_idx" ON "participation_invitations"("state", "sent_at");

-- CreateIndex
CREATE INDEX "placement_participation_season_id_status_idx" ON "placement_participation"("season_id", "status");

-- CreateIndex
CREATE INDEX "placement_participation_college_id_user_id_idx" ON "placement_participation"("college_id", "user_id");

-- CreateIndex
CREATE INDEX "placement_participation_college_id_season_id_updated_at_idx" ON "placement_participation"("college_id", "season_id", "updated_at");

-- CreateIndex
CREATE INDEX "preference_requests_participation_id_status_idx" ON "preference_requests"("participation_id", "status");

-- CreateIndex
CREATE INDEX "sections_batch_id_idx" ON "sections"("batch_id");

-- CreateIndex
CREATE INDEX "sections_department_id_batch_id_idx" ON "sections"("department_id", "batch_id");

-- CreateIndex
CREATE INDEX "users_college_id_status_last_active_at_idx" ON "users"("college_id", "status", "last_active_at");

-- CreateIndex
CREATE INDEX "users_college_id_kind_name_idx" ON "users"("college_id", "kind", "name");

