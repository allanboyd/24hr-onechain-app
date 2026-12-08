-- V3-50 (PF-11): indexes for the truck desk and GPS by truck, sign-out and refresh-token checks, devices per user.
CREATE INDEX "devices_user_idx" ON "devices" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "legs_truck_idx" ON "legs" USING btree ("truck_id");--> statement-breakpoint
CREATE INDEX "refresh_tokens_device_idx" ON "refresh_tokens" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "refresh_tokens_user_idx" ON "refresh_tokens" USING btree ("user_id");