import { Types } from 'mongoose';
import { AppError } from '../../utils/app-error';
import { slugify } from '../../utils/slug';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import { type CountryRepository, countryRepository } from '../countries/country.repository';
import { type DealCatalogueSync, dealCatalogueSync } from '../deals/deal-catalogue';
import type { LocationContext } from '../locations/location.types';
import {
  type CatalogueImageUpload,
  deleteCatalogueImage,
  imageAuditSnapshot,
  storeCatalogueImage,
} from '../media/catalogue-image';
import { type ProductRepository, productRepository } from '../products/product.repository';
import {
  type AdminCategoryDto,
  type AdminCategoryTreeNode,
  type CategoryDto,
  categoryAuditSnapshot,
  isCategoryVisible,
  type SubcategoryDto,
  toAdminCategoryDto,
  toCategorySummaryDto,
} from './category.dto';
import type { CategoryAttrs, CategoryIcon, CategoryRecord } from './category.model';
import { type CategoryRepository, categoryRepository } from './category.repository';

export interface CategoryInput {
  name: string;
  slug?: string | undefined;
  description?: string | null | undefined;
  parentId?: string | null | undefined;
  countryCode?: string | null | undefined;
  icon: CategoryIcon;
  enabled: boolean;
}

export type CategoryPatch = Partial<CategoryInput>;

/** The category and optional subcategory a product is filed under. */
export interface CategoryAssignment {
  category: CategoryRecord;
  subcategory: CategoryRecord | null;
  /** The narrowest country scope of the two, or null when both are global. */
  countryCode: string | null;
}

/** Category ids visible on the website of one country. */
export interface VisibleCategories {
  byId: Map<string, CategoryRecord>;
  topLevelIds: Types.ObjectId[];
  subcategoryIds: Types.ObjectId[];
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export class CategoryService {
  constructor(
    private readonly categories: CategoryRepository = categoryRepository,
    private readonly products: ProductRepository = productRepository,
    private readonly countries: CountryRepository = countryRepository,
    private readonly audit: AuditService = auditService,
    private readonly clock: () => Date = () => new Date(),
    private readonly dealSync: DealCatalogueSync = dealCatalogueSync,
  ) {}

  // ---------------------------------------------------------------- admin

  /** All categories as a tree (top-level categories with their subcategories), in display order. */
  async getTree(): Promise<AdminCategoryTreeNode[]> {
    const [all, productCounts, countryNames] = await Promise.all([
      this.categories.findAll(),
      this.products.countByCategory(),
      this.countryNames(),
    ]);
    const byId = new Map(all.map((category) => [category._id.toString(), category]));
    const childrenOf = new Map<string, CategoryRecord[]>();
    for (const category of all) {
      if (!category.parentId) continue;
      const key = category.parentId.toString();
      childrenOf.set(key, [...(childrenOf.get(key) ?? []), category]);
    }
    return all
      .filter((category) => !category.parentId)
      .map((top) => {
        const children = childrenOf.get(top._id.toString()) ?? [];
        return {
          ...toAdminCategoryDto(top, null, countryNames, productCounts.get(top._id.toString()) ?? 0, children.length),
          children: children.map((child) =>
            toAdminCategoryDto(child, byId.get(top._id.toString()) ?? null, countryNames, productCounts.get(child._id.toString()) ?? 0, 0),
          ),
        };
      });
  }

  async getAdmin(id: string): Promise<AdminCategoryDto> {
    const category = await this.findOrThrow(id);
    return this.toAdminDto(category);
  }

  async create(input: CategoryInput, actor: ActorContext): Promise<AdminCategoryDto> {
    const parent = input.parentId ? await this.loadParent(input.parentId, null) : null;
    const country = input.countryCode ? await this.loadCountry(input.countryCode) : null;
    this.assertScopeFitsParent(country?.code ?? null, parent);

    const slug = input.slug ?? slugify(input.name);
    if (!slug) throw AppError.invalidField('body.slug', 'Enter a URL name using letters and numbers');

    let created: CategoryRecord;
    try {
      created = await this.categories.create({
        name: input.name,
        slug,
        description: input.description ?? null,
        parentId: parent?._id ?? null,
        countryId: country?._id ?? null,
        countryCode: country?.code ?? null,
        icon: input.icon,
        image: null,
        sortOrder: await this.categories.nextSortOrder(parent?._id ?? null),
        enabled: input.enabled,
        createdBy: actor.userId ? new Types.ObjectId(actor.userId) : null,
        updatedBy: actor.userId ? new Types.ObjectId(actor.userId) : null,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw AppError.invalidField('body.slug', `Another category already uses the URL name "${slug}"`);
      throw error;
    }
    await this.audit.record(actor, {
      action: 'category.created',
      entityType: 'category',
      entityId: created._id,
      next: categoryAuditSnapshot(created),
    });
    return this.toAdminDto(created);
  }

  async update(id: string, patch: CategoryPatch, actor: ActorContext): Promise<AdminCategoryDto> {
    const existing = await this.findOrThrow(id);
    const set: Partial<CategoryAttrs> = {};
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.slug !== undefined) set.slug = patch.slug;
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.icon !== undefined) set.icon = patch.icon;
    if (patch.enabled !== undefined) set.enabled = patch.enabled;

    // Where the category sits in the tree.
    const parentChanged = patch.parentId !== undefined && (patch.parentId ?? null) !== (existing.parentId?.toString() ?? null);
    let parent = existing.parentId ? await this.categories.findById(existing.parentId) : null;
    if (parentChanged) {
      parent = patch.parentId ? await this.loadParent(patch.parentId, existing) : null;
      if (parent && (await this.categories.countChildren(existing._id)) > 0) {
        throw AppError.invalidField('body.parentId', 'This category has subcategories, so it cannot become a subcategory itself.');
      }
      set.parentId = parent?._id ?? null;
      set.sortOrder = await this.categories.nextSortOrder(parent?._id ?? null);
    }

    // Which countries it exists in.
    let countryCode = existing.countryCode;
    if (patch.countryCode !== undefined && (patch.countryCode ?? null) !== existing.countryCode) {
      const country = patch.countryCode ? await this.loadCountry(patch.countryCode) : null;
      countryCode = country?.code ?? null;
      set.countryId = country?._id ?? null;
      set.countryCode = countryCode;
    }
    if (parentChanged || set.countryCode !== undefined) {
      this.assertScopeFitsParent(countryCode, parent);
      await this.assertScopeFitsContents(existing, countryCode ?? parent?.countryCode ?? null);
    }

    if (actor.userId) set.updatedBy = new Types.ObjectId(actor.userId);
    let updated: CategoryRecord | null;
    try {
      updated = await this.categories.updateById(existing._id, set);
    } catch (error) {
      if (isDuplicateKeyError(error)) throw AppError.invalidField('body.slug', `Another category already uses the URL name "${set.slug}"`);
      throw error;
    }
    if (!updated) throw AppError.notFound('Category not found');

    if (parentChanged) await this.moveProducts(existing, parent);

    await this.audit.record(actor, {
      action: 'category.updated',
      entityType: 'category',
      entityId: existing._id,
      previous: categoryAuditSnapshot(existing),
      next: categoryAuditSnapshot(updated),
    });
    return this.toAdminDto(updated);
  }

  /** Moves a category one place up or down among its siblings. */
  async move(id: string, direction: 'up' | 'down', actor: ActorContext): Promise<AdminCategoryDto> {
    const category = await this.findOrThrow(id);
    const siblings = await this.categories.findSiblings(category.parentId);
    const index = siblings.findIndex((sibling) => sibling._id.equals(category._id));
    const target = direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= siblings.length) return this.toAdminDto(category);

    const reordered = [...siblings];
    [reordered[index], reordered[target]] = [reordered[target]!, reordered[index]!];
    const orders = reordered.map((sibling, position) => ({ id: sibling._id, sortOrder: (position + 1) * 10 }));
    await this.categories.setSortOrders(orders);

    const newOrder = orders.find((order) => order.id.equals(category._id))?.sortOrder ?? category.sortOrder;
    await this.audit.record(actor, {
      action: 'category.reordered',
      entityType: 'category',
      entityId: category._id,
      previous: { name: category.name, position: index + 1 },
      next: { name: category.name, position: target + 1 },
    });
    return this.toAdminDto({ ...category, sortOrder: newOrder });
  }

  /** Deletes an empty category (no subcategories, no products). */
  async delete(id: string, actor: ActorContext): Promise<void> {
    const category = await this.findOrThrow(id);
    const children = await this.categories.countChildren(category._id);
    if (children > 0) {
      const subcategories = children === 1 ? '1 subcategory' : `${children} subcategories`;
      throw AppError.conflict(`This category has ${subcategories}. Delete or move them first.`);
    }
    const products = await this.products.countInCategory(category._id);
    if (products > 0) {
      throw AppError.conflict(`${plural(products, 'product')} ${products === 1 ? 'uses' : 'use'} this category. Move them to another category first.`);
    }
    await this.categories.deleteById(category._id);
    await deleteCatalogueImage(category.image, 'category deleted');
    await this.audit.record(actor, {
      action: 'category.deleted',
      entityType: 'category',
      entityId: category._id,
      previous: categoryAuditSnapshot(category),
    });
  }

  async uploadImage(id: string, upload: CatalogueImageUpload, actor: ActorContext): Promise<AdminCategoryDto> {
    const existing = await this.findOrThrow(id);
    const image = await storeCatalogueImage('category-images', upload, actor.userId, this.clock());
    const updated = await this.categories.updateById(existing._id, {
      image,
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    if (!updated) {
      await deleteCatalogueImage(image, 'category vanished during upload');
      throw AppError.notFound('Category not found');
    }
    await deleteCatalogueImage(existing.image, 'category image replaced');
    await this.audit.record(actor, {
      action: 'category.image_uploaded',
      entityType: 'category',
      entityId: existing._id,
      previous: { name: existing.name, image: imageAuditSnapshot(existing.image) },
      next: { name: existing.name, image: imageAuditSnapshot(image) },
    });
    return this.toAdminDto(updated);
  }

  async removeImage(id: string, actor: ActorContext): Promise<AdminCategoryDto> {
    const existing = await this.findOrThrow(id);
    if (!existing.image) return this.toAdminDto(existing);
    const updated = await this.categories.updateById(existing._id, {
      image: null,
      ...(actor.userId ? { updatedBy: new Types.ObjectId(actor.userId) } : {}),
    });
    await deleteCatalogueImage(existing.image, 'category image removed');
    await this.audit.record(actor, {
      action: 'category.image_removed',
      entityType: 'category',
      entityId: existing._id,
      previous: { name: existing.name, image: imageAuditSnapshot(existing.image) },
      next: { name: existing.name, image: null },
    });
    return this.toAdminDto(updated ?? { ...existing, image: null });
  }

  async summary(): Promise<{ total: number; enabled: number; topLevel: number }> {
    return this.categories.countSummary();
  }

  /**
   * Resolves the category a product is filed under. A subcategory id files the product under the
   * subcategory and its parent.
   */
  async resolveAssignment(categoryId: string): Promise<CategoryAssignment> {
    const chosen = Types.ObjectId.isValid(categoryId) ? await this.categories.findById(categoryId) : null;
    if (!chosen) throw AppError.invalidField('body.categoryId', 'Choose a category');
    if (!chosen.parentId) return { category: chosen, subcategory: null, countryCode: chosen.countryCode };
    const parent = await this.categories.findById(chosen.parentId);
    if (!parent) throw AppError.invalidField('body.categoryId', 'This subcategory has no parent category. Choose another category.');
    return { category: parent, subcategory: chosen, countryCode: chosen.countryCode ?? parent.countryCode };
  }

  // ---------------------------------------------------------------- public

  async visibleCategories(countryCode: string): Promise<VisibleCategories> {
    const all = await this.categories.findAll();
    const byId = new Map(all.map((category) => [category._id.toString(), category]));
    const topLevelIds: Types.ObjectId[] = [];
    const subcategoryIds: Types.ObjectId[] = [];
    for (const category of all) {
      const parent = category.parentId ? (byId.get(category.parentId.toString()) ?? null) : null;
      if (!isCategoryVisible(category, parent, countryCode)) continue;
      (category.parentId ? subcategoryIds : topLevelIds).push(category._id);
    }
    return { byId, topLevelIds, subcategoryIds };
  }

  /** Visible top-level categories of a location with their visible subcategories and product counts. */
  async listForLocation(location: LocationContext): Promise<CategoryDto[]> {
    const visible = await this.visibleCategories(location.country.code);
    const counts = await this.visibleProductCounts(location.country.code, visible);
    return visible.topLevelIds
      .map((id) => visible.byId.get(id.toString())!)
      .map((category) => this.toCategoryDto(category, null, visible, counts, location));
  }

  async getPublic(location: LocationContext, slug: string): Promise<CategoryDto> {
    const visible = await this.visibleCategories(location.country.code);
    const category = [...visible.byId.values()].find((candidate) => candidate.slug === slug);
    const isVisible =
      !!category && [...visible.topLevelIds, ...visible.subcategoryIds].some((id) => id.equals(category._id));
    if (!category || !isVisible) throw AppError.notFound('Category not found');
    const counts = await this.visibleProductCounts(location.country.code, visible);
    const parent = category.parentId ? (visible.byId.get(category.parentId.toString()) ?? null) : null;
    return this.toCategoryDto(category, parent, visible, counts, location);
  }

  // ---------------------------------------------------------------- helpers

  private toCategoryDto(
    category: CategoryRecord,
    parent: CategoryRecord | null,
    visible: VisibleCategories,
    counts: Map<string, number>,
    location: LocationContext,
  ): CategoryDto {
    const subcategories: SubcategoryDto[] = parent
      ? []
      : visible.subcategoryIds
          .map((id) => visible.byId.get(id.toString())!)
          .filter((child) => child.parentId?.equals(category._id))
          .map((child) => ({
            ...toCategorySummaryDto(child, location),
            description: child.description,
            productCount: counts.get(child._id.toString()) ?? 0,
          }));
    return {
      ...toCategorySummaryDto(category, location),
      description: category.description,
      productCount: counts.get(category._id.toString()) ?? 0,
      parent: parent ? toCategorySummaryDto(parent, location) : null,
      subcategories,
    };
  }

  /** Visible products per visible category; a top-level count includes its visible subcategories. */
  private async visibleProductCounts(countryCode: string, visible: VisibleCategories): Promise<Map<string, number>> {
    const rows = await this.products.countVisibleByCategoryPair(countryCode);
    const visibleTop = new Set(visible.topLevelIds.map(String));
    const visibleSub = new Set(visible.subcategoryIds.map(String));
    const counts = new Map<string, number>();
    const add = (id: string, count: number) => counts.set(id, (counts.get(id) ?? 0) + count);
    for (const row of rows) {
      const top = row.categoryId.toString();
      if (!visibleTop.has(top)) continue;
      if (row.subcategoryId) {
        const sub = row.subcategoryId.toString();
        if (!visibleSub.has(sub)) continue;
        add(sub, row.count);
      }
      add(top, row.count);
    }
    return counts;
  }

  private async findOrThrow(id: string): Promise<CategoryRecord> {
    const category = await this.categories.findById(id);
    if (!category) throw AppError.notFound('Category not found');
    return category;
  }

  private async loadParent(parentId: string, self: CategoryRecord | null): Promise<CategoryRecord> {
    if (self && self._id.equals(parentId)) throw AppError.invalidField('body.parentId', 'A category cannot be its own parent');
    const parent = await this.categories.findById(parentId);
    if (!parent) throw AppError.invalidField('body.parentId', 'Choose a parent category');
    if (parent.parentId) {
      throw AppError.invalidField('body.parentId', 'Choose a top-level category as the parent: subcategories cannot have their own subcategories');
    }
    return parent;
  }

  private async loadCountry(code: string) {
    const country = await this.countries.findByCode(code);
    if (!country) throw AppError.invalidField('body.countryCode', 'Choose a country');
    return country;
  }

  private assertScopeFitsParent(countryCode: string | null, parent: CategoryRecord | null): void {
    if (parent?.countryCode && countryCode && countryCode !== parent.countryCode) {
      throw AppError.invalidField('body.countryCode', `The parent category "${parent.name}" exists only in ${parent.countryCode}`);
    }
  }

  /** A category limited to one country cannot hold subcategories or products of other countries. */
  private async assertScopeFitsContents(category: CategoryRecord, effectiveCountry: string | null): Promise<void> {
    if (!effectiveCountry) return;
    const children = await this.categories.findChildrenOutsideCountry(category._id, effectiveCountry);
    if (children.length > 0) {
      throw AppError.invalidField(
        'body.countryCode',
        `Subcategories of other countries would be left inside: ${children.map((child) => child.name).join(', ')}`,
      );
    }
    const products = await this.products.countInCategoryOutsideCountry(category._id, effectiveCountry);
    if (products > 0) {
      throw AppError.invalidField(
        'body.countryCode',
        `${plural(products, 'product')} in this category ${products === 1 ? 'is' : 'are'} sold outside ${effectiveCountry}. Change their availability first.`,
      );
    }
  }

  /** Keeps products' category and subcategory consistent after a category moved in the tree. */
  private async moveProducts(before: CategoryRecord, newParent: CategoryRecord | null): Promise<void> {
    if (before.parentId && newParent) {
      await this.products.moveSubcategoryProducts(before._id, newParent._id);
      await this.dealSync.subcategoryMoved(before._id, newParent._id);
    } else if (before.parentId && !newParent) {
      await this.products.promoteSubcategoryProducts(before._id);
      await this.dealSync.subcategoryPromoted(before._id);
    } else if (!before.parentId && newParent) {
      await this.products.demoteCategoryProducts(before._id, newParent._id);
      await this.dealSync.categoryDemoted(before._id, newParent._id);
    }
  }

  private async countryNames(): Promise<Map<string, string>> {
    const countries = await this.countries.findAll();
    return new Map(countries.map((country) => [country.code, country.name]));
  }

  private async toAdminDto(category: CategoryRecord): Promise<AdminCategoryDto> {
    const [parent, countryNames, productCount, childCount] = await Promise.all([
      category.parentId ? this.categories.findById(category.parentId) : Promise.resolve(null),
      this.countryNames(),
      this.products.countInCategory(category._id),
      category.parentId ? Promise.resolve(0) : this.categories.countChildren(category._id),
    ]);
    return toAdminCategoryDto(category, parent, countryNames, productCount, childCount);
  }
}

export const categoryService = new CategoryService();
